import { UnauthorizedException } from '@nestjs/common';

/**
 * Utente o password rifiutati dal server LDAP (bind con codice 49) o dal mock.
 * Distinta dagli altri 401 (gruppo mancante, LDAP irraggiungibile o non
 * configurato): solo questa conta per il limite dei tentativi di login.
 */
export class InvalidCredentialsException extends UnauthorizedException {
  constructor() {
    super('Credenziali non valide');
  }
}
