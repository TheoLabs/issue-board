import { Module } from '@nestjs/common';
import { PlansService } from './plans.service';
import { PlanChatService } from './plan-chat.service';
import { PlanSyncService } from './plan-sync.service';
import { PlansController } from './plans.controller';
// 기획 삭제 시 연결된 이슈를 지우고 남은 상위 이슈의 상태를 다시 산출한다.
import { IssuesModule } from '../issues/issues.module';

@Module({
  imports: [IssuesModule],
  controllers: [PlansController],
  providers: [PlansService, PlanSyncService, PlanChatService],
  exports: [PlansService],
})
export class PlansModule {}
