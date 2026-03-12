import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MandatoryChannel, JoinRequest } from '../entities';
import { ChannelService } from './channel.service';
import { JoinRequestService } from './join-request.service';

@Module({
  imports: [TypeOrmModule.forFeature([MandatoryChannel, JoinRequest])],
  providers: [ChannelService, JoinRequestService],
  exports: [ChannelService, JoinRequestService],
})
export class AdminModule {}
