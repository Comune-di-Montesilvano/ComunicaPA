import { IsArray, IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

/** Stessi filtri di GET admin/campaigns/:id/stats/recipients. */
export class StartResendScanDto {
  @IsOptional() @IsString() @MaxLength(255) search?: string;
  @IsOptional() @IsString() @MaxLength(64) status?: string;
  @IsOptional() @IsString() @MaxLength(64) deliveryStatus?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) tags?: string[];
  @IsOptional() @IsString() @MaxLength(16) hasDownload?: string;
  @IsOptional() @IsString() @MaxLength(64) postalDeliveryStatus?: string;
  @IsOptional() @IsString() @MaxLength(128) downloadChannels?: string;
  @IsOptional() @IsIn(['yes', 'no']) resent?: string;
  /** Numero mostrato all'operatore in conferma: se diverso dal totale reale la risposta lo segnala. */
  @IsOptional() @IsInt() @Min(0) expectedTotal?: number;
}
