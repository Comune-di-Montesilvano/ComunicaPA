import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { AuthController } from './auth.controller.js';
import type { AuthService } from './auth.service.js';
import { LoginBlockedException, type LoginThrottleService } from './login-throttle.service.js';

describe('AuthController.login', () => {
  const dto = { username: 'mrossi', password: 'x' };
  const req = { ip: '10.0.0.1' } as Request;

  it('passa username e IP al limite e restituisce la risposta del login', async () => {
    const auth = { loginWithLdap: vi.fn().mockResolvedValue({ access_token: 't' }) };
    const throttle = { run: vi.fn((_u: string, _ip: string, login: () => Promise<unknown>) => login()) };
    const res = { setHeader: vi.fn() };
    const controller = new AuthController(auth as unknown as AuthService, throttle as unknown as LoginThrottleService);
    expect(await controller.login(dto, req, res as unknown as Response)).toEqual({ access_token: 't' });
    expect(throttle.run).toHaveBeenCalledWith('mrossi', '10.0.0.1', expect.any(Function));
    expect(auth.loginWithLdap).toHaveBeenCalledWith(dto);
    expect(res.setHeader).not.toHaveBeenCalled();
  });

  it('blocco → header Retry-After', async () => {
    const throttle = { run: vi.fn().mockRejectedValue(new LoginBlockedException(840)) };
    const res = { setHeader: vi.fn() };
    const controller = new AuthController({} as AuthService, throttle as unknown as LoginThrottleService);
    await expect(controller.login(dto, req, res as unknown as Response)).rejects.toBeInstanceOf(LoginBlockedException);
    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '840');
  });
});
