import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { RESEND_DECISIONS, RESEND_OUTCOMES, type ResendDecision, type ResendOutcome } from '../resend-outcome.util.js';

export class SetResendDecisionDto {
  @IsIn(RESEND_DECISIONS as unknown as string[]) decision!: ResendDecision;
}

export class SetResendOutcomeDecisionDto {
  @IsIn(RESEND_OUTCOMES as unknown as string[]) outcome!: ResendOutcome;
  @IsIn(RESEND_DECISIONS as unknown as string[]) decision!: ResendDecision;
}

export class RenameResendScanDto {
  @IsString() @MinLength(1) @MaxLength(255) newCampaignName!: string;
}
