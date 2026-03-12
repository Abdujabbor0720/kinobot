import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BotService } from './bot.service';
import { SubscriptionGuard } from './subscription.guard';
import { MovieModule } from '../movies';
import { UserModule } from '../users';
import { AdminModule } from '../admin';

@Module({
  imports: [
    ConfigModule,
    MovieModule,
    UserModule,
    AdminModule,
  ],
  providers: [BotService, SubscriptionGuard],
  exports: [BotService, SubscriptionGuard],
})
export class BotModule {}
