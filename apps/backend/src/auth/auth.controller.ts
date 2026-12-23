import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Request, Res } from '@nestjs/common';
import type { Request as ExpressRequest, Response } from 'express';
import { AuthService } from './auth.service.js';
import { LoginBlockedException, LoginThrottleService } from './login-throttle.service.js';
import { LoginDto } from './dto/login.dto.js';
import type { AuthResponseDto } from './dto/auth-response.dto.js';
import type { JwtOperatorPayload } from '@comunicapa/shared-types';
import { Public } from './decorators/public.decorator.js';
import { Roles } from './decorators/roles.decorator.js';

@Controller('admin/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly loginThrottle: LoginThrottleService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponseDto> {
    try {
      return await this.loginThrottle.run(dto.username, req.ip, () => this.authService.loginWithLdap(dto));
    } catch (err) {
      if (err instanceof LoginBlockedException) res.setHeader('Retry-After', String(err.retryAfterSeconds));
      throw err;
    }
  }

  @Get('me')
  @Roles('user', 'admin')
  me(@Request() req: { user: JwtOperatorPayload }): JwtOperatorPayload {
    return req.user;
  }
}
