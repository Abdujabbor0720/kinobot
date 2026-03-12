# 🎬 Kino Bot - High-Performance Telegram Movie Bot

A production-ready Telegram bot built with **NestJS**, **TypeORM**, **PostgreSQL**, and **Telegraf.js** for serving 20,000+ monthly active users.

## Features

- ✅ **Automatic Movie Indexing** - Listens to channel posts and extracts movie codes from hashtags (#123)
- ✅ **Mandatory Subscription Check** - Force users to join channels before accessing movies
- ✅ **Admin Management** - Add/remove mandatory channels via bot commands
- ✅ **High Performance** - B-tree indexed queries, connection pooling, async operations
- ✅ **Multi-language Support** - Uzbek and Russian messages

## Architecture

```
src/
├── admin/          # Admin module for channel management
├── bot/            # Bot service with Telegraf integration
├── config/         # Configuration management
├── entities/       # TypeORM entities (User, Movie, MandatoryChannel)
├── movies/         # Movie service for indexing and retrieval
├── users/          # User service for user management
├── app.module.ts   # Main application module
└── main.ts         # Application entry point
```

## Prerequisites

1. **Node.js** >= 18.x
2. **PostgreSQL** >= 14.x (installed natively)
3. **Telegram Bot Token** from [@BotFather](https://t.me/BotFather)

## Installation

### 1. Clone and Install Dependencies

```bash
cd "Kino bot"
npm install
```

### 2. PostgreSQL Setup

Create database:

```sql
-- Connect to PostgreSQL
psql -U postgres

-- Create database
CREATE DATABASE kino_bot;

-- Verify
\l
```

### 3. Environment Configuration

Copy `.env.example` to `.env` and configure:

```env
# Telegram Bot Token from @BotFather
BOT_TOKEN=your_bot_token_here

# PostgreSQL Configuration
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=your_password_here
DB_DATABASE=kino_bot

# Source Channel ID (your movie channel)
SOURCE_CHANNEL_ID=-1001234567890

# Admin Telegram ID
ADMIN_TELEGRAM_ID=7108854464
```

### 4. Run the Bot

**Development:**
```bash
npm run start:dev
```

**Production:**
```bash
npm run build
npm run start:prod
```

## Admin Commands

| Command | Description | Usage |
|---------|-------------|-------|
| `/add_channel` | Add mandatory channel | `/add_channel <link> <tg_id> <type> <title>` |
| `/remove_channel` | Remove channel | `/remove_channel <tg_id>` |
| `/list_channels` | List all channels | `/list_channels` |
| `/stats` | View bot statistics | `/stats` |

### Channel Types

- `public` - Public channel/group with a username
- `private` - Private channel with invite link
- `request` - Request-based join (zayavka)

### Example

```
/add_channel https://t.me/my_channel -1001234567890 public Kino Channel
```

## How It Works

### 1. Movie Indexing

The bot listens to `channel_post` events from your movie channel. When a post contains a hashtag with a number (e.g., `#123 Movie Name`), it automatically extracts and stores:

- **Code**: The numeric identifier (123)
- **Message ID**: For later `copyMessage` operation
- **Source Channel ID**: Where the movie is stored

### 2. User Flow

1. User sends `/start`
2. Bot checks if user is subscribed to all mandatory channels
3. If not subscribed → Shows channel buttons + "Check" button
4. If subscribed → User can request movies by code

### 3. Movie Delivery

1. User sends a code (e.g., `123` or `#123`)
2. Bot looks up the movie in PostgreSQL (O(log n) via B-tree index)
3. Bot uses `copyMessage` to forward the original post with all formatting preserved

## Database Schema

### Users Table
```sql
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    telegram_id BIGINT UNIQUE NOT NULL,
    username VARCHAR(255),
    first_name VARCHAR(255),
    last_name VARCHAR(255),
    joined_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX idx_user_telegram_id ON users(telegram_id);
```

### Movies Table
```sql
CREATE TABLE movies (
    id SERIAL PRIMARY KEY,
    code VARCHAR(50) NOT NULL,
    message_id BIGINT NOT NULL,
    source_channel_id BIGINT NOT NULL,
    title VARCHAR(500),
    created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX idx_movie_code ON movies(code); -- B-tree index
```

### Mandatory Channels Table
```sql
CREATE TABLE mandatory_channels (
    id SERIAL PRIMARY KEY,
    telegram_id BIGINT UNIQUE NOT NULL,
    link VARCHAR(255) NOT NULL,
    title VARCHAR(255) NOT NULL,
    type VARCHAR(20) DEFAULT 'public',
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT NOW()
);
```

## Performance Optimizations

1. **B-tree Index** on `movies.code` for O(log n) lookups
2. **Connection Pooling** with max 20 connections
3. **Async/Await** for all database operations
4. **Upsert Pattern** to handle duplicate movie codes gracefully

## Bot Setup in Telegram

1. Create bot via [@BotFather](https://t.me/BotFather)
2. Get the bot token
3. **Important**: Add your bot as an admin to your movie channel so it can read posts
4. Configure the `SOURCE_CHANNEL_ID` in `.env`

## Production Deployment

### Using PM2

```bash
npm install -g pm2
npm run build
pm2 start dist/main.js --name kino-bot
pm2 save
pm2 startup
```

### Environment Variables for Production

```env
NODE_ENV=production
BOT_TOKEN=your_production_token
DB_HOST=your_db_host
DB_PASSWORD=your_secure_password
```

## License

ISC
