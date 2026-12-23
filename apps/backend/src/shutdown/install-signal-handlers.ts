import { Logger, type INestApplication } from '@nestjs/common';
import { errorMessage } from '../common/error-message.js';
import { ShutdownService } from './shutdown.service.js';

export interface SignalHandlerOptions {
  /** Attesa massima dei lavori in corso. */
  drainMs: number;
  /** Attesa massima di app.close() (DB, Redis, HTTP). */
  closeMs: number;
  /** Solo per i test. */
  exit?: (code: number) => void;
  /** Solo per i test. */
  source?: { on(event: string, listener: () => void): unknown };
}

/**
 * Sostituisce `app.enableShutdownHooks()`, che eseguirebbe subito app.close()
 * e poi rimanderebbe il segnale al processo: nel container Node è il PID 1 e
 * il kernel lo ignora. Qui l'uscita è esplicita e sempre entro
 * drainMs + closeMs, sotto lo `stop_grace_period` del compose.
 */
export function installSignalHandlers(app: INestApplication, opts: SignalHandlerOptions): void {
  const logger = new Logger('Shutdown');
  const exit = opts.exit ?? ((code: number) => process.exit(code));
  const source = opts.source ?? process;
  let started = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (started) return;
    started = true;
    logger.log(`Ricevuto ${signal}`);
    const abort = (): void => {
      logger.error('Stop non concluso nei tempi: uscita forzata');
      exit(1);
    };
    let watchdog = setTimeout(abort, opts.drainMs + opts.closeMs);
    try {
      await app.get(ShutdownService).drain(opts.drainMs);
      clearTimeout(watchdog);
      watchdog = setTimeout(abort, opts.closeMs);
      await app.close();
      clearTimeout(watchdog);
      exit(0);
    } catch (err) {
      clearTimeout(watchdog);
      logger.error(`Errore durante lo stop: ${errorMessage(err)}`);
      exit(1);
    }
  };

  for (const signal of ['SIGTERM', 'SIGINT']) source.on(signal, () => void shutdown(signal));
}
