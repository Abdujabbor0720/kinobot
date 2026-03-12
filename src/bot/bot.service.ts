import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Telegraf, Context, Markup } from 'telegraf';
import { Message, Update } from 'telegraf/typings/core/types/typegram';
import { MovieService } from '../movies';
import { UserService } from '../users';
import { ChannelService, JoinRequestService } from '../admin';
import { SubscriptionGuard } from './subscription.guard';
import { ChannelType, ChatType } from '../entities';

// Admin state types
type AdminState = 'idle' | 'waiting_channel_input' | 'waiting_channel_id_for_invite';

@Injectable()
export class BotService implements OnModuleInit {
  private readonly logger = new Logger(BotService.name);
  private bot: Telegraf<Context>;
  private readonly adminId: string;
  private readonly sourceChannelId: string;
  
  // Admin state management
  private adminState: AdminState = 'idle';
  private pendingInviteLink: string = '';
  
  // Regex to extract movie code from hashtag (e.g., #123, #4567)
  private readonly codeRegex = /#(\d+)/g;

  // Main menu keyboard (for regular users)
  private readonly mainMenuKeyboard = Markup.keyboard([
    ['❓ Yordam'],
  ]).resize();

  // Admin menu keyboard
  private readonly adminMenuKeyboard = Markup.keyboard([
    ['❓ Yordam'],
    ['⚙️ Admin Panel'],
  ]).resize();

  // Admin panel keyboard (inside admin panel)
  private readonly adminPanelKeyboard = Markup.keyboard([
    ['➕ Kanal(Guruh) qoshish', '➖ Kanal(Guruh) ochirish'],
    ['📋 Kanallar(Guruhlar)', '📊 Statistika'],
    ['◀️ Orqaga'],
  ]).resize();

  constructor(
    private readonly configService: ConfigService,
    private readonly movieService: MovieService,
    private readonly userService: UserService,
    private readonly channelService: ChannelService,
    private readonly joinRequestService: JoinRequestService,
    private readonly subscriptionGuard: SubscriptionGuard,
  ) {
    const token = this.configService.get<string>('bot.token');
    if (!token) {
      throw new Error('BOT_TOKEN is not defined');
    }
    
    this.bot = new Telegraf(token);
    
    const adminId = this.configService.get<string>('bot.adminTelegramId');
    if (!adminId) {
      throw new Error('ADMIN_TELEGRAM_ID is not defined');
    }
    this.adminId = adminId;
    
    const sourceChannelId = this.configService.get<string>('bot.sourceChannelId');
    if (!sourceChannelId) {
      throw new Error('SOURCE_CHANNEL_ID is not defined');
    }
    this.sourceChannelId = sourceChannelId;
  }

  async onModuleInit() {
    this.setupHandlers();
    await this.launchBot();
  }

  private setupHandlers() {
    // Handle /start command
    this.bot.start(async (ctx) => {
      await this.handleStart(ctx);
    });

    // Handle /help command
    this.bot.help(async (ctx) => {
      await this.handleHelp(ctx);
    });

    // Menu button handlers
    this.bot.hears('❓ Yordam', async (ctx) => {
      await this.handleHelp(ctx);
    });

    this.bot.hears('⚙️ Admin Panel', async (ctx) => {
      await this.handleAdminPanel(ctx);
    });

    // Admin panel button handlers
    this.bot.hears('➕ Kanal(Guruh) qoshish', async (ctx) => {
      await this.handleAddChannelPrompt(ctx);
    });

    this.bot.hears('➖ Kanal(Guruh) ochirish', async (ctx) => {
      await this.handleRemoveChannelPrompt(ctx);
    });

    this.bot.hears('📋 Kanallar(Guruhlar)', async (ctx) => {
      await this.handleListChannelsButton(ctx);
    });

    this.bot.hears('📊 Statistika', async (ctx) => {
      await this.handleStatsButton(ctx);
    });

    this.bot.hears('◀️ Orqaga', async (ctx) => {
      await this.handleBackButton(ctx);
    });

    this.bot.hears('❌ Bekor qilish', async (ctx) => {
      await this.handleCancel(ctx);
    });

    // Admin commands
    this.bot.command('add_channel', async (ctx) => {
      await this.handleAddChannel(ctx);
    });

    this.bot.command('remove_channel', async (ctx) => {
      await this.handleRemoveChannel(ctx);
    });

    this.bot.command('list_channels', async (ctx) => {
      await this.handleListChannels(ctx);
    });

    this.bot.command('stats', async (ctx) => {
      await this.handleStats(ctx);
    });

    // Handle dynamic channel removal callback
    this.bot.action(/^remove_channel_(.+)$/, async (ctx) => {
      await this.handleRemoveChannelCallback(ctx);
    });

    // Handle channel posts (auto-indexing)
    this.bot.on('channel_post', async (ctx) => {
      await this.handleChannelPost(ctx);
    });

    // Handle edited channel posts (update indexed movies)
    this.bot.on('edited_channel_post', async (ctx) => {
      await this.handleEditedChannelPost(ctx);
    });

    // Handle chat join requests (for request-based channels/groups)
    this.bot.on('chat_join_request', async (ctx) => {
      await this.handleChatJoinRequest(ctx);
    });

    // Handle subscription check callback
    this.bot.action('check_subscription', async (ctx) => {
      await this.handleSubscriptionCheck(ctx);
    });

    // Handle text messages (movie code search)
    this.bot.on('text', async (ctx) => {
      await this.handleTextMessage(ctx);
    });

    // Error handling
    this.bot.catch((err, ctx) => {
      this.logger.error(`Bot error for ${ctx.updateType}:`, err);
    });
  }

  /**
   * Handle chat join request (when user requests to join a request-based channel/group)
   */
  private async handleChatJoinRequest(ctx: Context) {
    const update = ctx.update as any;
    const chatJoinRequest = update.chat_join_request;
    
    if (!chatJoinRequest) return;

    const userId = chatJoinRequest.from.id.toString();
    const channelId = chatJoinRequest.chat.id.toString();
    const username = chatJoinRequest.from.username;
    const firstName = chatJoinRequest.from.first_name;

    this.logger.log(`Join request received: user ${userId} -> channel ${channelId}`);

    // Save the join request to database
    await this.joinRequestService.saveJoinRequest(
      userId,
      channelId,
      username,
      firstName,
    );

    // Note: We don't auto-approve here. Admin will approve manually.
    // The important thing is that we recorded the request.
  }

  private async launchBot() {
    try {
      await this.bot.launch();
      this.logger.log('🤖 Bot launched successfully!');
      
      // Enable graceful shutdown
      process.once('SIGINT', () => this.bot.stop('SIGINT'));
      process.once('SIGTERM', () => this.bot.stop('SIGTERM'));
    } catch (error) {
      this.logger.error('Failed to launch bot:', error);
      throw error;
    }
  }

  /**
   * Handle /start command
   */
  private async handleStart(ctx: Context) {
    if (!ctx.from) return;

    // Save/update user
    await this.userService.upsertUser(
      ctx.from.id.toString(),
      ctx.from.username,
      ctx.from.first_name,
      ctx.from.last_name,
    );

    // Check subscription
    const result = await this.subscriptionGuard.checkSubscription(
      this.bot,
      ctx.from.id,
    );

    if (!result.isSubscribed) {
      const message = this.subscriptionGuard.getSubscriptionMessage(
        result.missingChannels.length,
      );
      const keyboard = this.subscriptionGuard.generateSubscriptionKeyboard(
        result.missingChannels,
      );

      await ctx.reply(message, { reply_markup: keyboard });
      return;
    }

    // Determine which keyboard to show
    const isAdmin = ctx.from.id.toString() === this.adminId;
    const keyboard = isAdmin ? this.adminMenuKeyboard : this.mainMenuKeyboard;

    const welcomeMessage = 
      `🎬 *Xush kelibsiz! / Добро пожаловать!*\n\n` +
      `Kino kodini yuboring va men sizga kinoni yuboraman.\n` +
      `Отправьте код фильма, и я пришлю вам фильм.\n\n` +
      `📝 *Misol / Пример:* \`123\``;

    await ctx.reply(welcomeMessage, { 
      parse_mode: 'Markdown',
      ...keyboard,
    });
  }

  /**
   * Handle search prompt
   */
  private async handleSearchPrompt(ctx: Context) {
    if (!ctx.from) return;

    // Check subscription first
    const result = await this.subscriptionGuard.checkSubscription(
      this.bot,
      ctx.from.id,
    );

    if (!result.isSubscribed) {
      const message = this.subscriptionGuard.getSubscriptionMessage(
        result.missingChannels.length,
      );
      const keyboard = this.subscriptionGuard.generateSubscriptionKeyboard(
        result.missingChannels,
      );
      await ctx.reply(message, { reply_markup: keyboard });
      return;
    }

    await ctx.reply(
      `🔍 *Kino izlash / Поиск фильма*\n\n` +
      `Kino kodini yuboring:\n` +
      `Отправьте код фильма:\n\n` +
      `📝 *Misol / Пример:* \`123\``,
      { parse_mode: 'Markdown' }
    );
  }

  /**
   * Handle public stats (for all users)
   */
  private async handlePublicStats(ctx: Context) {
    const [movieCount] = await Promise.all([
      this.movieService.getTotalCount(),
    ]);

    const message = 
      `📊 *Bot statistikasi / Статистика бота*\n\n` +
      `🎬 Kinolar soni / Количество фильмов: *${movieCount}*`;

    await ctx.reply(message, { parse_mode: 'Markdown' });
  }

  /**
   * Handle show channels
   */
  private async handleShowChannels(ctx: Context) {
    const channels = await this.channelService.getActiveChannels();

    if (channels.length === 0) {
      await ctx.reply('📢 Hozircha kanallar(Guruhlar) yo\'q / Пока нет каналов');
      return;
    }

    let message = `📢 *Bizning kanallarimiz(Guruhlarimiz) / Наши каналы:*\n\n`;

    const buttons = channels.map((channel) => [
      {
        text: `📢 ${channel.title}`,
        url: channel.link,
      },
    ]);

    await ctx.reply(message, {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: buttons,
      },
    });
  }

  /**
   * Handle admin panel
   */
  private async handleAdminPanel(ctx: Context) {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      return;
    }

    const [userCount, movieCount, channelCount] = await Promise.all([
      this.userService.getTotalCount(),
      this.movieService.getTotalCount(),
      this.channelService.getActiveCount(),
    ]);

    const message = 
      `⚙️ Admin Panel\n\n` +
      `👥 Foydalanuvchilar: ${userCount}\n` +
      `🎬 Kinolar: ${movieCount}\n` +
      `📢 Kanallar(Guruhlar): ${channelCount}`;

    await ctx.reply(message, this.adminPanelKeyboard);
  }

  /**
   * Handle /help command
   */
  private async handleHelp(ctx: Context) {
    const helpMessage = 
      `🎬 *Kino Bot Yordam / Помощь*\n\n` +
      `📌 *Foydalanish / Использование:*\n` +
      `Kino kodini yuboring (masalan: \`123\`)\n` +
      `Отправьте код фильма (например: \`123\`)\n\n` +
      `📌 *Qayerdan kod olish / Где взять код:*\n` +
      `Kino kanalimizdan / С нашего канала`;

    await ctx.reply(helpMessage, { parse_mode: 'Markdown' });
  }

  /**
   * Handle /add_channel command (Admin only)
   * Format: /add_channel <link> <tg_id> <type> <title>
   * Types: public, private, request
   */
  private async handleAddChannel(ctx: Context) {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      await ctx.reply('❌ Bu buyruq faqat admin uchun / Эта команда только для админа');
      return;
    }

    const message = ctx.message as Message.TextMessage;
    const args = message.text.split(' ').slice(1);

    if (args.length < 4) {
      await ctx.reply(
        `📝 *Format:*\n` +
        `/add_channel <link> <tg_id> <type> <title>\n\n` +
        `*Types:* public, private, request\n\n` +
        `*Misol / Пример:*\n` +
        `/add_channel https://t.me/channel -1001234567890 public Kino Channel`,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    const [link, telegramId, type, ...titleParts] = args;
    const title = titleParts.join(' ');

    if (!['public', 'private', 'request'].includes(type)) {
      await ctx.reply('❌ Type must be: public, private, or request');
      return;
    }

    try {
      await this.channelService.addChannel(
        telegramId,
        link,
        title,
        type as ChannelType,
      );

      await ctx.reply(
        `✅ Kanal(Guruh) qo'shildi / Канал добавлен:\n\n` +
        `📢 *${title}*\n` +
        `🔗 ${link}\n` +
        `🆔 ${telegramId}\n` +
        `📋 Type: ${type}`,
        { parse_mode: 'Markdown' }
      );
    } catch (error: any) {
      this.logger.error('Failed to add channel:', error);
      await ctx.reply(`❌ Xatolik / Ошибка: ${error.message}`);
    }
  }

  /**
   * Handle /remove_channel command (Admin only)
   */
  private async handleRemoveChannel(ctx: Context) {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      await ctx.reply('❌ Bu buyruq faqat admin uchun / Эта команда только для админа');
      return;
    }

    const message = ctx.message as Message.TextMessage;
    const args = message.text.split(' ').slice(1);

    if (args.length < 1) {
      await ctx.reply(
        `📝 *Format:*\n/remove_channel <tg_id>\n\n` +
        `*Misol / Пример:*\n/remove_channel -1001234567890`,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    const [telegramId] = args;

    const removed = await this.channelService.removeChannel(telegramId);

    if (removed) {
      await ctx.reply(`✅ Kanal(Guruh) o'chirildi / Канал удалён: ${telegramId}`);
    } else {
      await ctx.reply(`❌ Kanal(Guruh) topilmadi / Канал не найден: ${telegramId}`);
    }
  }

  /**
   * Handle /list_channels command (Admin only)
   */
  private async handleListChannels(ctx: Context) {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      await ctx.reply('❌ Bu buyruq faqat admin uchun / Эта команда только для админа');
      return;
    }

    const channels = await this.channelService.getAllChannels();

    if (channels.length === 0) {
      await ctx.reply('📋 Kanallar(Guruhlar) yo\'q / Нет каналов');
      return;
    }

    let message = `📋 *Majburiy kanallar(Guruhlar) / Обязательные каналы:*\n\n`;
    for (const channel of channels) {
      const status = channel.isActive ? '✅' : '❌';
      message += `${status} *${channel.title}*\n`;
      message += `   🆔 \`${channel.telegramId}\`\n`;
      message += `   🔗 ${channel.link}\n`;
      message += `   📋 Type: ${channel.type}\n\n`;
    }

    await ctx.reply(message, { parse_mode: 'Markdown' });
  }

  /**
   * Handle /stats command (Admin only)
   */
  private async handleStats(ctx: Context) {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      await ctx.reply('❌ Bu buyruq faqat admin uchun / Эта команда только для админа');
      return;
    }

    const [userCount, movieCount, channelCount] = await Promise.all([
      this.userService.getTotalCount(),
      this.movieService.getTotalCount(),
      this.channelService.getActiveCount(),
    ]);

    const message = 
      `📊 *Bot statistikasi / Статистика бота*\n\n` +
      `👥 Foydalanuvchilar / Пользователи: *${userCount}*\n` +
      `🎬 Kinolar / Фильмы: *${movieCount}*\n` +
      `📢 Faol kanallar(Guruhlar) / Активные каналы: *${channelCount}*`;

    await ctx.reply(message, { parse_mode: 'Markdown' });
  }

  /**
   * Handle admin add channel prompt (button)
   */
  private async handleAddChannelPrompt(ctx: Context) {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      return;
    }

    this.adminState = 'waiting_channel_input';

    await ctx.reply(
      `➕ *Kanal/Guruh qo'shish*\n\n` +
      `━━━━━━━━━━━━━━━━━━━━━\n` +
      `📌 *MUHIM: Avval botni kanal/guruhga ADMIN qilib qo'shing!*\n` +
      `━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `*🔓 Ochiq (Public) kanal/guruh uchun:*\n` +
      `• Botni admin qiling\n` +
      `• @username yoki link yuboring\n\n` +
      `*🔒 Yopiq (Private) kanal/guruh uchun:*\n` +
      `• Botni admin qiling\n` +
      `• "Invite users via link" ruxsatini bering\n` +
      `• Kanal/guruh ID sini yuboring\n\n` +
      `*🚪 Zayafka (Request) guruh uchun:*\n` +
      `• "Approve new members" yoqilgan guruh\n` +
      `• Botni admin qiling (+ approve members ruxsati)\n` +
      `• Guruh ID sini yuboring\n\n` +
      `━━━━━━━━━━━━━━━━━━━━━\n` +
      `*📝 ID olish usuli:*\n` +
      `1. @userinfobot ga kanal/guruhdan post forward qiling\n` +
      `2. "Id" qatoridagi raqamni ko'chiring\n\n` +
      `*✏️ Misollar:*\n` +
      `\`-1001234567890\`\n` +
      `\`https://t.me/channel_name\`\n` +
      `\`@channel_name\``,
      { 
        parse_mode: 'Markdown',
        ...Markup.keyboard([['❌ Bekor qilish']]).resize()
      }
    );
  }

  /**
   * Handle cancel button
   */
  private async handleCancel(ctx: Context) {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      return;
    }

    this.adminState = 'idle';
    this.pendingInviteLink = '';
    await ctx.reply('❌ Bekor qilindi', this.adminPanelKeyboard);
  }

  /**
   * Handle admin channel input (ID or URL)
   */
  private async handleChannelInput(ctx: Context, input: string): Promise<boolean> {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      return false;
    }

    if (this.adminState !== 'waiting_channel_input') {
      return false;
    }

    this.adminState = 'idle';

    let telegramId: string = '';
    let link: string = '';
    let title: string = '';
    let channelType: ChannelType = ChannelType.PUBLIC;
    let chatType: ChatType = ChatType.CHANNEL;

    try {
      // Check if input is a numeric ID (e.g., -1001234567890)
      if (/^-?\d+$/.test(input.trim())) {
        telegramId = input.trim();
        
        // Get channel info from Telegram
        try {
          const chat = await this.bot.telegram.getChat(telegramId);
          title = (chat as any).title || 'Unknown';
          
          // Detect chat type (channel or group)
          const tgChatType = (chat as any).type;
          if (tgChatType === 'channel') {
            chatType = ChatType.CHANNEL;
          } else if (tgChatType === 'supergroup') {
            chatType = ChatType.SUPERGROUP;
          } else if (tgChatType === 'group') {
            chatType = ChatType.GROUP;
          }
          
          const hasUsername = !!(chat as any).username;
          const joinByRequest = (chat as any).join_by_request === true;
          
          // Determine subscription type and link
          if (hasUsername) {
            // Public channel/group with username
            link = `https://t.me/${(chat as any).username}`;
            channelType = joinByRequest ? ChannelType.REQUEST : ChannelType.PUBLIC;
          } else if (joinByRequest) {
            // Private + Request-based (zayafka)
            channelType = ChannelType.REQUEST;
            if ((chat as any).invite_link) {
              link = (chat as any).invite_link;
            } else {
              try {
                const inviteLink = await this.bot.telegram.createChatInviteLink(telegramId, {
                  creates_join_request: true,
                });
                link = inviteLink.invite_link;
              } catch {
                await ctx.reply(
                  '❌ Zayafka kanal/guruh uchun invite link yaratib bo\'lmadi.\n\n' +
                  '• Botni admin qiling\n' +
                  '• "Invite users via link" ruxsatini bering',
                  this.adminPanelKeyboard
                );
                return true;
              }
            }
          } else {
            // Private channel/group without username
            channelType = ChannelType.PRIVATE;
            if ((chat as any).invite_link) {
              link = (chat as any).invite_link;
            } else {
              try {
                const inviteLink = await this.bot.telegram.createChatInviteLink(telegramId, {});
                link = inviteLink.invite_link;
              } catch {
                await ctx.reply(
                  '❌ Private kanal/guruh uchun invite link yaratib bo\'lmadi.\n\n' +
                  '• Botni admin qiling\n' +
                  '• "Invite users via link" ruxsatini bering',
                  this.adminPanelKeyboard
                );
                return true;
              }
            }
          }
        } catch (error: any) {
          await ctx.reply(
            '❌ Bot bu kanal/guruhga kira olmadi.\n\n' +
            'Iltimos, botni admin qilib qo\'shing.',
            this.adminPanelKeyboard
          );
          return true;
        }
      }
      // Check if input is a URL (e.g., https://t.me/channel or https://t.me/+xxx)
      else if (input.includes('t.me/')) {
        // Check if it's an invite link (t.me/+xxx or t.me/joinchat/xxx)
        if (input.includes('/+') || input.includes('/joinchat/')) {
          // Save invite link and ask for channel ID
          const inviteLink = input.trim();
          
          await ctx.reply(
            `🔗 Invite link qabul qilindi!\n\n` +
            `Endi kanal/guruh *ID*sini yuboring.\n\n` +
            `📌 ID olish uchun:\n` +
            `1. Kanal/guruhdan istalgan postni @userinfobot ga forward qiling\n` +
            `2. "Id" qatoridagi raqamni yuboring\n\n` +
            `*Misol:* \`-1001234567890\`\n\n` +
            `_Invite link saqlanadi: ${inviteLink}_`,
            { 
              parse_mode: 'Markdown',
              ...Markup.keyboard([['❌ Bekor qilish']]).resize()
            }
          );
          
          // Save invite link in a temporary state
          this.pendingInviteLink = inviteLink;
          this.adminState = 'waiting_channel_id_for_invite';
          return true;
        }
        
        // Extract username from URL
        const match = input.match(/t\.me\/([a-zA-Z0-9_]+)/);
        if (match) {
          const username = match[1];
          
          try {
            const chat = await this.bot.telegram.getChat('@' + username);
            telegramId = chat.id.toString();
            title = (chat as any).title || username;
            link = `https://t.me/${username}`;
            
            // Detect chat type
            const tgChatType = (chat as any).type;
            if (tgChatType === 'channel') {
              chatType = ChatType.CHANNEL;
            } else if (tgChatType === 'supergroup') {
              chatType = ChatType.SUPERGROUP;
            } else if (tgChatType === 'group') {
              chatType = ChatType.GROUP;
            }
            
            // Check if join by request
            const joinByRequest = (chat as any).join_by_request === true;
            channelType = joinByRequest ? ChannelType.REQUEST : ChannelType.PUBLIC;
          } catch {
            await ctx.reply(
              '❌ Kanal/guruh topilmadi.\n\n' +
              'Botni admin qilib qo\'shing.',
              this.adminPanelKeyboard
            );
            return true;
          }
        } else {
          await ctx.reply('❌ Noto\'g\'ri URL format', this.adminPanelKeyboard);
          return true;
        }
      }
      // Check if input is @username
      else if (input.startsWith('@')) {
        const username = input.trim();
        
        try {
          const chat = await this.bot.telegram.getChat(username);
          telegramId = chat.id.toString();
          title = (chat as any).title || username.slice(1);
          link = `https://t.me/${username.slice(1)}`;
          
          // Detect chat type
          const tgChatType = (chat as any).type;
          if (tgChatType === 'channel') {
            chatType = ChatType.CHANNEL;
          } else if (tgChatType === 'supergroup') {
            chatType = ChatType.SUPERGROUP;
          } else if (tgChatType === 'group') {
            chatType = ChatType.GROUP;
          }
          
          // Check if join by request
          const joinByRequest = (chat as any).join_by_request === true;
          channelType = joinByRequest ? ChannelType.REQUEST : ChannelType.PUBLIC;
        } catch {
          await ctx.reply(
            '❌ Kanal/guruh topilmadi.\n\n' +
            'Botni admin qilib qo\'shing.',
            this.adminPanelKeyboard
          );
          return true;
        }
      }
      else {
        await ctx.reply(
          '❌ Noto\'g\'ri format.\n\n' +
          'ID, URL yoki @username yuboring.',
          this.adminPanelKeyboard
        );
        return true;
      }

      // Add channel to database
      await this.channelService.addChannel(
        telegramId,
        link,
        title,
        channelType,
        chatType,
      );

      // Type labels for message
      const typeLabels: Record<ChannelType, string> = {
        [ChannelType.PUBLIC]: '🔓 Ochiq (Public)',
        [ChannelType.PRIVATE]: '🔒 Yopiq (Private)',
        [ChannelType.REQUEST]: '🚪 Zayafka (Request)',
      };
      
      const chatTypeLabels: Record<ChatType, string> = {
        [ChatType.CHANNEL]: '📢 Kanal',
        [ChatType.GROUP]: '👥 Guruh',
        [ChatType.SUPERGROUP]: '👥 Superguruh',
      };

      await ctx.reply(
        `✅ Qo'shildi!\n\n` +
        `📢 *${title}*\n` +
        `🏷 Turi: ${chatTypeLabels[chatType]}\n` +
        `📋 Holati: ${typeLabels[channelType]}\n` +
        `🔗 ${link}\n` +
        `🆔 \`${telegramId}\``,
        { parse_mode: 'Markdown', ...this.adminPanelKeyboard }
      );

      return true;
    } catch (error: any) {
      this.logger.error('Failed to add channel:', error);
      await ctx.reply(`❌ Xatolik: ${error.message}`, this.adminPanelKeyboard);
      return true;
    }
  }

  /**
   * Handle channel ID input for invite link
   */
  private async handleChannelIdForInvite(ctx: Context, input: string): Promise<boolean> {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      return false;
    }

    if (this.adminState !== 'waiting_channel_id_for_invite') {
      return false;
    }

    // Check if input is a valid channel ID
    if (!/^-?\d+$/.test(input.trim())) {
      await ctx.reply(
        '❌ Noto\'g\'ri ID format.\n\n' +
        'Iltimos, kanal/guruh ID raqamini yuboring.\n' +
        'Misol: `-1001234567890`',
        { parse_mode: 'Markdown', ...Markup.keyboard([['❌ Bekor qilish']]).resize() }
      );
      return true;
    }

    const telegramId = input.trim();
    const inviteLink = this.pendingInviteLink;
    
    // Reset state
    this.adminState = 'idle';
    this.pendingInviteLink = '';

    try {
      // Get channel info from Telegram
      const chat = await this.bot.telegram.getChat(telegramId);
      const title = (chat as any).title || 'Unknown';
      
      // Detect chat type
      let chatType: ChatType = ChatType.CHANNEL;
      const tgChatType = (chat as any).type;
      if (tgChatType === 'channel') {
        chatType = ChatType.CHANNEL;
      } else if (tgChatType === 'supergroup') {
        chatType = ChatType.SUPERGROUP;
      } else if (tgChatType === 'group') {
        chatType = ChatType.GROUP;
      }
      
      // Check if join by request
      const joinByRequest = (chat as any).join_by_request === true;
      const hasUsername = !!(chat as any).username;
      
      // Determine channel type
      let channelType: ChannelType;
      if (joinByRequest) {
        channelType = ChannelType.REQUEST;
      } else if (hasUsername) {
        channelType = ChannelType.PUBLIC;
      } else {
        channelType = ChannelType.PRIVATE;
      }

      // Add channel to database with provided invite link
      await this.channelService.addChannel(
        telegramId,
        inviteLink,
        title,
        channelType,
        chatType,
      );

      // Type labels for message
      const typeLabels: Record<ChannelType, string> = {
        [ChannelType.PUBLIC]: '🔓 Ochiq (Public)',
        [ChannelType.PRIVATE]: '🔒 Yopiq (Private)',
        [ChannelType.REQUEST]: '🚪 Zayafka (Request)',
      };
      
      const chatTypeLabels: Record<ChatType, string> = {
        [ChatType.CHANNEL]: '📢 Kanal',
        [ChatType.GROUP]: '👥 Guruh',
        [ChatType.SUPERGROUP]: '👥 Superguruh',
      };

      await ctx.reply(
        `✅ Qo'shildi!\n\n` +
        `📢 *${title}*\n` +
        `🏷 Turi: ${chatTypeLabels[chatType]}\n` +
        `📋 Holati: ${typeLabels[channelType]}\n` +
        `🔗 ${inviteLink}\n` +
        `🆔 \`${telegramId}\``,
        { parse_mode: 'Markdown', ...this.adminPanelKeyboard }
      );

      return true;
    } catch (error: any) {
      this.logger.error('Failed to add channel with invite link:', error);
      await ctx.reply(
        `❌ Bot bu kanal/guruhga kira olmadi.\n\n` +
        `Iltimos, botni admin qilib qo'shing va qayta urinib ko'ring.`,
        this.adminPanelKeyboard
      );
      return true;
    }
  }

  /**
   * Handle admin remove channel prompt (button)
   */
  private async handleRemoveChannelPrompt(ctx: Context) {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      return;
    }

    // Show list of channels with remove buttons
    const channels = await this.channelService.getAllChannels();

    if (channels.length === 0) {
      await ctx.reply('📋 Kanallar(guruhlar) yoq');
      return;
    }

    const buttons = channels.map((channel) => [{
      text: `❌ ${channel.title}`,
      callback_data: `remove_channel_${channel.telegramId}`,
    }]);

    await ctx.reply(
      `🗑 Kanal(guruh) ochirish\n\nOchirmoqchi bolgan kanal(guruh)ni tanlang:`,
      { reply_markup: { inline_keyboard: buttons } }
    );
  }

  /**
   * Handle list channels button
   */
  private async handleListChannelsButton(ctx: Context) {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      return;
    }

    const channels = await this.channelService.getAllChannels();

    if (channels.length === 0) {
      await ctx.reply('📋 Kanallar/guruhlar yo\'q');
      return;
    }

    // Type labels
    const typeLabels: Record<string, string> = {
      'public': '🔓 Ochiq',
      'private': '🔒 Yopiq',
      'request': '🚪 Zayafka',
    };
    
    const chatTypeLabels: Record<string, string> = {
      'channel': '📢 Kanal',
      'group': '👥 Guruh',
      'supergroup': '👥 Superguruh',
    };

    let message = `📋 *Majburiy kanallar/guruhlar:*\n\n`;

    for (const channel of channels) {
      const status = channel.isActive ? '✅' : '❌';
      const chatTypeLabel = chatTypeLabels[channel.chatType] || '📢 Kanal';
      const typeLabel = typeLabels[channel.type] || '🔓 Ochiq';
      
      message += `${status} *${channel.title}*\n`;
      message += `   🏷 ${chatTypeLabel} | ${typeLabel}\n`;
      message += `   🔗 ${channel.link}\n`;
      message += `   🆔 \`${channel.telegramId}\`\n\n`;
    }

    await ctx.reply(message, { parse_mode: 'Markdown' });
  }

  /**
   * Handle stats button
   */
  private async handleStatsButton(ctx: Context) {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      return;
    }

    const [userCount, movieCount, channelCount] = await Promise.all([
      this.userService.getTotalCount(),
      this.movieService.getTotalCount(),
      this.channelService.getActiveCount(),
    ]);

    const message = 
      `📊 Bot statistikasi\n\n` +
      `👥 Foydalanuvchilar: ${userCount}\n` +
      `🎬 Kinolar: ${movieCount}\n` +
      `📢 Faol kanallar(guruhlar): ${channelCount}`;

    await ctx.reply(message);
  }

  /**
   * Handle back button
   */
  private async handleBackButton(ctx: Context) {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      // For non-admin, just show main menu
      await ctx.reply('Asosiy menyu', this.mainMenuKeyboard);
      return;
    }

    const message = `Asosiy menyu`;
    await ctx.reply(message, this.adminMenuKeyboard);
  }

  /**
   * Handle remove channel callback (dynamic)
   */
  private async handleRemoveChannelCallback(ctx: Context) {
    if (!ctx.from || ctx.from.id.toString() !== this.adminId) {
      await ctx.answerCbQuery('❌ Ruxsat yoq');
      return;
    }

    // Extract channel ID from callback data
    const callbackData = (ctx.callbackQuery as any)?.data as string;
    const match = callbackData?.match(/^remove_channel_(.+)$/);
    
    if (!match) {
      await ctx.answerCbQuery('❌ Xatolik');
      return;
    }

    const telegramId = match[1];
    const removed = await this.channelService.removeChannel(telegramId);

    if (removed) {
      await ctx.answerCbQuery('✅ Kanal(guruh) ochirildi');
      
      // Refresh the channel list
      const channels = await this.channelService.getAllChannels();

      if (channels.length === 0) {
        await ctx.editMessageText('📋 Barcha kanallar(guruhlar) ochirildi');
        return;
      }

      const buttons = channels.map((channel) => [{
        text: `❌ ${channel.title}`,
        callback_data: `remove_channel_${channel.telegramId}`,
      }]);

      await ctx.editMessageText(
        `🗑 Kanal(guruh) o'chirish\n\nOchirmoqchi bolgan kanal(guruh)ni tanlang:`,
        { reply_markup: { inline_keyboard: buttons } }
      );
    } else {
      await ctx.answerCbQuery('❌ Kanal(guruh) topilmadi');
    }
  }

  /**
   * Handle channel posts - Auto-indexing movies
   */
  private async handleChannelPost(ctx: Context) {
    const post = ctx.channelPost as Message.TextMessage | Message.CaptionableMessage;
    if (!post) return;

    const chat = ctx.chat;
    if (!chat) return;

    // Only process posts from the source channel
    if (chat.id.toString() !== this.sourceChannelId) {
      return;
    }

    await this.indexMovieFromPost(post, chat.id.toString(), 'new');
  }

  /**
   * Handle edited channel posts (update indexed movies)
   */
  private async handleEditedChannelPost(ctx: Context) {
    const post = (ctx.update as any).edited_channel_post as Message.TextMessage | Message.CaptionableMessage;
    if (!post) return;

    const chat = ctx.chat;
    if (!chat) return;

    // Only process posts from the source channel
    if (chat.id.toString() !== this.sourceChannelId) {
      return;
    }

    await this.indexMovieFromPost(post, chat.id.toString(), 'edited');
  }

  /**
   * Extract and index movies from a channel post
   */
  private async indexMovieFromPost(
    post: Message.TextMessage | Message.CaptionableMessage,
    channelId: string,
    type: 'new' | 'edited',
  ) {
    // Get text from message (either text or caption)
    let text = '';
    if ('text' in post && post.text) {
      text = post.text;
    } else if ('caption' in post && post.caption) {
      text = post.caption;
    }

    if (!text) {
      this.logger.debug(`Post ${post.message_id} has no text/caption, skipping`);
      return;
    }

    // Extract ALL codes from the message using regex
    // Pattern: # followed by digits (e.g., #123, #4567, #12345)
    const codeMatches = [...text.matchAll(/#(\d+)/g)];
    
    if (codeMatches.length === 0) {
      this.logger.debug(`Post ${post.message_id} has no #code hashtags, skipping`);
      return;
    }

    this.logger.log(
      `📬 Processing ${type} post ${post.message_id}: found ${codeMatches.length} code(s)`,
    );

    // Process each code found
    for (const match of codeMatches) {
      const code = match[1];
      
      // Validate code - must be numeric only
      if (!/^\d+$/.test(code)) {
        this.logger.warn(`Invalid code format: ${code}, skipping`);
        continue;
      }

      try {
        await this.movieService.saveMovie(
          code,
          post.message_id.toString(),
          channelId,
          text.substring(0, 500), // Store first 500 chars as title/description
        );
        
        this.logger.log(
          `📥 ${type === 'new' ? 'Indexed' : 'Updated'} movie: code=${code}, messageId=${post.message_id}`,
        );
      } catch (error: any) {
        this.logger.error(`Failed to index movie code ${code}:`, error.message);
      }
    }
  }

  /**
   * Handle subscription check callback
   */
  private async handleSubscriptionCheck(ctx: Context) {
    if (!ctx.from) return;

    const result = await this.subscriptionGuard.checkSubscription(
      this.bot,
      ctx.from.id,
    );

    if (result.isSubscribed) {
      await ctx.answerCbQuery('✅ Obuna tasdiqlandi / Подписка подтверждена!');
      await ctx.editMessageText(
        `✅ *Obuna tasdiqlandi! / Подписка подтверждена!*\n\n` +
        `Endi kino kodini yuboring.\n` +
        `Теперь отправьте код фильма.`,
        { parse_mode: 'Markdown' }
      );
    } else {
      await ctx.answerCbQuery(
        '❌ Hali obuna bo\'lmadingiz / Вы ещё не подписаны',
        { show_alert: true }
      );

      const message = this.subscriptionGuard.getSubscriptionMessage(
        result.missingChannels.length,
      );
      const keyboard = this.subscriptionGuard.generateSubscriptionKeyboard(
        result.missingChannels,
      );

      await ctx.editMessageText(message, { reply_markup: keyboard });
    }
  }

  /**
   * Handle text messages (movie code search)
   */
  private async handleTextMessage(ctx: Context) {
    if (!ctx.from) return;

    const message = ctx.message as Message.TextMessage;
    if (!message.text) return;

    // Skip commands
    if (message.text.startsWith('/')) return;

    // Skip menu buttons (these are handled by bot.hears())
    const menuButtons = [
      '❓ Yordam',
      '⚙️ Admin Panel', 
      '➕ Kanal(Guruh) qoshish',
      '➖ Kanal(Guruh) ochirish',
      '📋 Kanallar(Guruhlar)',
      '📊 Statistika',
      '◀️ Orqaga',
      '❌ Bekor qilish',
    ];
    if (menuButtons.includes(message.text)) return;

    // Check if admin is adding a channel
    if (ctx.from.id.toString() === this.adminId && this.adminState === 'waiting_channel_input') {
      const handled = await this.handleChannelInput(ctx, message.text);
      if (handled) return;
    }

    // Check if admin is adding channel ID for invite link
    if (ctx.from.id.toString() === this.adminId && this.adminState === 'waiting_channel_id_for_invite') {
      const handled = await this.handleChannelIdForInvite(ctx, message.text);
      if (handled) return;
    }

    // Save/update user
    await this.userService.upsertUser(
      ctx.from.id.toString(),
      ctx.from.username,
      ctx.from.first_name,
      ctx.from.last_name,
    );

    // Check subscription first
    const subscriptionResult = await this.subscriptionGuard.checkSubscription(
      this.bot,
      ctx.from.id,
    );

    if (!subscriptionResult.isSubscribed) {
      const subMessage = this.subscriptionGuard.getSubscriptionMessage(
        subscriptionResult.missingChannels.length,
      );
      const keyboard = this.subscriptionGuard.generateSubscriptionKeyboard(
        subscriptionResult.missingChannels,
      );

      await ctx.reply(subMessage, { reply_markup: keyboard });
      return;
    }

    // Extract code from message (support both "123" and "#123")
    const codeMatch = message.text.match(/^#?(\d+)$/);
    
    if (!codeMatch) {
      // Show error for invalid format
      await ctx.reply(
        `❌ *Noto'g'ri format!*\n\n` +
        `Iltimos, faqat raqam yuboring:\n` +
        `✅ \`123\` yoki \`#123\`\n\n` +
        `❌ \`/123\` \`12+\` \`abc123\``,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    const code = codeMatch[1];

    // Find movie by code
    const movie = await this.movieService.findByCode(code);

    if (!movie) {
      await ctx.reply(
        `❌ Kino topilmadi / Фильм не найден\n\n` +
        `Kod: \`${code}\`\n\n` +
        `Iltimos, to'g'ri kodni tekshiring.\n` +
        `Пожалуйста, проверьте правильность кода.`,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    try {
      // Copy the original message to preserve formatting
      await this.bot.telegram.copyMessage(
        ctx.chat!.id,
        parseInt(movie.sourceChannelId),
        parseInt(movie.messageId),
      );

      this.logger.log(
        `📤 Delivered movie: code=${code} to user=${ctx.from.id}`,
      );
    } catch (error: any) {
      this.logger.error(`Failed to deliver movie ${code}:`, error);
      await ctx.reply(
        `❌ Xatolik yuz berdi / Произошла ошибка\n\n` +
        `Iltimos, keyinroq urinib ko'ring.\n` +
        `Пожалуйста, попробуйте позже.`
      );
    }
  }

  /**
   * Get bot instance for external use
   */
  getBotInstance(): Telegraf<Context> {
    return this.bot;
  }
}
