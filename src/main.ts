import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Logger } from '@nestjs/common';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  
  try {
    const app = await NestFactory.create(AppModule, {
      logger: ['error', 'warn', 'log', 'debug'],
    });
    
    // Enable graceful shutdown
    app.enableShutdownHooks();
    
    // Start the application (no HTTP server needed for pure bot)
    await app.init();
    
    logger.log('🚀 Kino Bot application started successfully!');
    logger.log('📦 Database connected and synchronized');
    logger.log('🤖 Bot is now listening for messages...');
    
  } catch (error) {
    logger.error('Failed to start application:', error);
    process.exit(1);
  }
}

bootstrap();
