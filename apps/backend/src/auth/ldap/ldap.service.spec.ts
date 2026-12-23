import { vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { LdapService, groupsByCnFilter, recursiveMembershipFilter, userLookupFilter } from './ldap.service.js';
import { InvalidCredentialsException } from './invalid-credentials.exception.js';
import ldapjs from 'ldapjs';

// Solo il client è finto: le classi filtro restano quelle vere, il servizio le
// costruisce e i test ne leggono la forma testuale (toString) e i valori.
// Forma runtime dei filtri ldapjs 3 (@ldapjs/filter): `filters`, `value` e `toBer`
// esistono ma @types/ldapjs non li dichiara.
type FilterNode = {
  type: string;
  attribute?: string;
  matchType?: string;
  matchingRule?: string;
  value?: string;
  filters?: FilterNode[];
  toString(): string;
  toBer(): { buffer: Buffer };
};
const node = (f: object) => f as unknown as FilterNode;

vi.mock('ldapjs', async (importOriginal) => {
  const actual = await importOriginal<{ default: typeof ldapjs }>();
  return { default: { ...actual.default, createClient: vi.fn() } };
});

const mockClient = {
  bind: jest.fn(),
  search: jest.fn(),
  unbind: jest.fn(),
};

async function buildService(host: string, adminUsernames: string[] = []): Promise<LdapService> {
  const module = await Test.createTestingModule({
    providers: [
      LdapService,
      {
        provide: ConfigService,
        useValue: {
          get: (key: string) => {
            const cfg: Record<string, unknown> = {
              'ldap.host': host,
              'ldap.baseDn': 'DC=test,DC=local',
              'ldap.userDnTemplate': '%s@test.local',
              'ldap.tlsSkipVerify': true,
              'ldap.adminGroup': 'COMUNICAPA_ADMINS',
              'ldap.requiredGroup': 'COMUNICAPA_USERS',
              'ldap.adminUsernames': adminUsernames,
            };
            return cfg[key];
          },
        },
      },
    ],
  }).compile();
  return module.get<LdapService>(LdapService);
}

describe('LdapService', () => {
  let service: LdapService;

  beforeEach(async () => {
    jest.clearAllMocks();
    (ldapjs.createClient as jest.Mock).mockReturnValue(mockClient);
    mockClient.unbind.mockImplementation((cb: () => void) => cb());

    service = await buildService('ldap://localhost:389');
  });

  it('should resolve with role=admin when user is in admin group', async () => {
    mockClient.bind.mockImplementation(
      (_dn: string, _pw: string, cb: (err: null) => void) => cb(null),
    );

    const mockSearchRes = {
      on: jest.fn().mockImplementation(function (
        this: typeof mockSearchRes,
        event: string,
        cb: (...args: unknown[]) => void,
      ) {
        if (event === 'searchEntry') {
          cb({
            object: {
              sAMAccountName: 'mario.rossi',
              displayName: 'Mario Rossi',
              memberOf: [
                'CN=COMUNICAPA_ADMINS,OU=Groups,DC=test,DC=local',
                'CN=COMUNICAPA_USERS,OU=Groups,DC=test,DC=local',
              ],
            },
          });
        }
        if (event === 'end') {
          cb({ status: 0 });
        }
        return this;
      }),
    };

    mockClient.search.mockImplementation(
      (
        _base: string,
        _opts: unknown,
        cb: (err: null, res: typeof mockSearchRes) => void,
      ) => cb(null, mockSearchRes),
    );

    const result = await service.authenticate('mario.rossi', 'password123');

    expect(result.username).toBe('mario.rossi');
    expect(result.role).toBe('admin');
    expect(result.displayName).toBe('Mario Rossi');
  });

  it('should resolve with role=user using recursive membership check if user is not in required group directly', async () => {
    mockClient.bind.mockImplementation(
      (_dn: string, _pw: string, cb: (err: null) => void) => cb(null),
    );

    mockClient.search.mockImplementation((_base: string, searchOpts: any, cb: any) => {
      const filter = String(searchOpts.filter ?? '');

      const mockSearchRes = {
        on: jest.fn().mockImplementation(function (
          this: typeof mockSearchRes,
          event: string,
          eventCb: (...args: unknown[]) => void,
        ) {
          if (event === 'searchEntry') {
            if (filter.includes('1.2.840.113556.1.4.1941')) {
              // recursive check
              if (filter.includes('CN=COMUNICAPA_USERS')) {
                eventCb({
                  object: {
                    sAMAccountName: 'mario.rossi',
                  },
                });
              }
            } else if (filter.includes('sAMAccountName=mario.rossi')) {
              // User search: returns user with only unrelated direct groups
              eventCb({
                object: {
                  sAMAccountName: 'mario.rossi',
                  displayName: 'Mario Rossi',
                  memberOf: ['CN=UNRELATED_GROUP,OU=Groups,DC=test,DC=local'],
                },
              });
            } else if (filter.includes('objectClass=group')) {
              // findGroupDns search: returns group CNs and DNs
              eventCb({
                object: {
                  cn: 'COMUNICAPA_USERS',
                  distinguishedName: 'CN=COMUNICAPA_USERS,OU=Groups,DC=test,DC=local',
                },
              });
              eventCb({
                object: {
                  cn: 'COMUNICAPA_ADMINS',
                  distinguishedName: 'CN=COMUNICAPA_ADMINS,OU=Groups,DC=test,DC=local',
                },
              });
            }
          }
          if (event === 'end') {
            eventCb({ status: 0 });
          }
          return this;
        }),
      };
      cb(null, mockSearchRes);
    });

    const result = await service.authenticate('mario.rossi', 'password123');

    expect(result.username).toBe('mario.rossi');
    expect(result.role).toBe('user');
    expect(result.displayName).toBe('Mario Rossi');
  });

  it('should promote to role=admin via LDAP_ADMIN_USERNAMES override even if not in admin group', async () => {
    service = await buildService('ldap://localhost:389', ['mario.rossi']);

    mockClient.bind.mockImplementation(
      (_dn: string, _pw: string, cb: (err: null) => void) => cb(null),
    );

    const mockSearchRes = {
      on: jest.fn().mockImplementation(function (
        this: typeof mockSearchRes,
        event: string,
        cb: (...args: unknown[]) => void,
      ) {
        if (event === 'searchEntry') {
          cb({
            object: {
              sAMAccountName: 'mario.rossi',
              displayName: 'Mario Rossi',
              memberOf: ['CN=COMUNICAPA_USERS,OU=Groups,DC=test,DC=local'],
            },
          });
        }
        if (event === 'end') {
          cb({ status: 0 });
        }
        return this;
      }),
    };

    mockClient.search.mockImplementation(
      (
        _base: string,
        _opts: unknown,
        cb: (err: null, res: typeof mockSearchRes) => void,
      ) => cb(null, mockSearchRes),
    );

    const result = await service.authenticate('mario.rossi', 'password123');

    expect(result.role).toBe('admin');
  });

  it('should match LDAP_ADMIN_USERNAMES case-insensitively', async () => {
    service = await buildService('ldap://localhost:389', ['MARIO.ROSSI']);

    mockClient.bind.mockImplementation(
      (_dn: string, _pw: string, cb: (err: null) => void) => cb(null),
    );

    const mockSearchRes = {
      on: jest.fn().mockImplementation(function (
        this: typeof mockSearchRes,
        event: string,
        cb: (...args: unknown[]) => void,
      ) {
        if (event === 'searchEntry') {
          cb({
            object: {
              sAMAccountName: 'mario.rossi',
              displayName: 'Mario Rossi',
              memberOf: ['CN=COMUNICAPA_USERS,OU=Groups,DC=test,DC=local'],
            },
          });
        }
        if (event === 'end') {
          cb({ status: 0 });
        }
        return this;
      }),
    };

    mockClient.search.mockImplementation(
      (
        _base: string,
        _opts: unknown,
        cb: (err: null, res: typeof mockSearchRes) => void,
      ) => cb(null, mockSearchRes),
    );

    const result = await service.authenticate('mario.rossi', 'password123');

    expect(result.role).toBe('admin');
  });

  it('should reject when bind fails (wrong password)', async () => {
    mockClient.bind.mockImplementation(
      (_dn: string, _pw: string, cb: (err: Error) => void) =>
        cb(new Error('Invalid credentials')),
    );

    await expect(service.authenticate('mario.rossi', 'wrongpass')).rejects.toThrow(
      'Credenziali non valide',
    );
  });

  it('should NOT accept mock credentials when host is a real LDAP server', async () => {
    mockClient.bind.mockImplementation(
      (_dn: string, _pw: string, cb: (err: Error) => void) =>
        cb(new Error('Invalid credentials')),
    );

    await expect(service.authenticate('admin', 'admin')).rejects.toThrow(
      'Credenziali non valide',
    );
    expect(mockClient.bind).toHaveBeenCalled();
  });

  describe('mock mode (LDAP_HOST=mock)', () => {
    beforeEach(async () => {
      service = await buildService('mock');
    });

    it('accepts admin/admin with role=admin', async () => {
      const result = await service.authenticate('admin', 'admin');
      expect(result.role).toBe('admin');
      expect(ldapjs.createClient).not.toHaveBeenCalled();
    });

    it('accepts operator/operator with role=user', async () => {
      const result = await service.authenticate('operator', 'operator');
      expect(result.role).toBe('user');
    });

    it('promotes operator to role=admin via LDAP_ADMIN_USERNAMES override', async () => {
      service = await buildService('mock', ['operator']);
      const result = await service.authenticate('operator', 'operator');
      expect(result.role).toBe('admin');
    });

    it('rejects any other credentials without contacting LDAP', async () => {
      await expect(service.authenticate('admin', 'wrong')).rejects.toThrow(
        'Credenziali non valide',
      );
      expect(ldapjs.createClient).not.toHaveBeenCalled();
    });
  });
});

describe('LdapService — password errata distinta dagli altri errori', () => {
  const failBind = async (err: Error): Promise<unknown> => {
    jest.clearAllMocks();
    (ldapjs.createClient as jest.Mock).mockReturnValue(mockClient);
    mockClient.unbind.mockImplementation((cb: () => void) => cb());
    mockClient.bind.mockImplementation((_dn: string, _pw: string, cb: (e: Error) => void) => cb(err));
    const service = await buildService('ldap://localhost:389');
    return service.authenticate('mrossi', 'x').catch((e: unknown) => e);
  };

  it('bind rifiutato con codice LDAP 49 → InvalidCredentialsException', async () => {
    const err = await failBind(Object.assign(new Error('Invalid Credentials'), { code: 49 }));
    expect(err).toBeInstanceOf(InvalidCredentialsException);
    expect((err as Error).message).toBe('Credenziali non valide');
  });

  it('server irraggiungibile → 401 con lo stesso testo, ma non InvalidCredentialsException', async () => {
    const err = await failBind(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }));
    expect(err).not.toBeInstanceOf(InvalidCredentialsException);
    expect((err as { getStatus(): number }).getStatus()).toBe(401);
    expect((err as Error).message).toBe('Credenziali non valide');
  });

  it('modalità mock: password errata → InvalidCredentialsException', async () => {
    const service = await buildService('mock');
    expect(await service.authenticate('admin', 'x').catch((e: unknown) => e)).toBeInstanceOf(InvalidCredentialsException);
  });
});

describe('filtri LDAP (oggetti ldapjs)', () => {
  it('ricerca utente per sAMAccountName o userPrincipalName', () => {
    expect(userLookupFilter('mario.rossi@test.local').toString()).toBe(
      '(|(sAMAccountName=mario.rossi@test.local)(userPrincipalName=mario.rossi@test.local))',
    );
  });

  it('appartenenza ricorsiva: DN con parentesi e asterisco arriva al server così com\'è', () => {
    const groupDn = 'CN=Ufficio (IT)*,OU=Gruppi,DC=test,DC=local';
    const filter = recursiveMembershipFilter('mario.rossi', groupDn);
    const [user, member] = node(filter).filters ?? [];
    expect(user.toString()).toBe('(|(sAMAccountName=mario.rossi)(userPrincipalName=mario.rossi))');
    expect([member?.attribute, member?.matchingRule, member?.value]).toEqual(['memberOf', '1.2.840.113556.1.4.1941', groupDn]);
    // Sul filo (BER) il valore è il DN letterale, non `\28`/`\2a`.
    expect(Buffer.from(node(filter).toBer().buffer).includes(Buffer.from(groupDn))).toBe(true);
  });

  it('gruppi per CN, scartando quelli non configurati (vuoti)', () => {
    expect(groupsByCnFilter(['COMUNICAPA_USERS', '', 'Ufficio (IT)']).toString()).toBe(
      '(&(objectClass=group)(|(cn=COMUNICAPA_USERS)(cn=Ufficio \\28IT\\29)))',
    );
  });
});

describe('LdapService — filtro di ricerca', () => {
  it('username con metacaratteri LDAP resta un valore, non altera il filtro', async () => {
    jest.clearAllMocks();
    (ldapjs.createClient as jest.Mock).mockReturnValue(mockClient);
    mockClient.unbind.mockImplementation((cb: () => void) => cb());
    mockClient.bind.mockImplementation((_dn: string, _pw: string, cb: (err: null) => void) => cb(null));
    const filters: ldapjs.OrFilter[] = [];
    mockClient.search.mockImplementation((_base: string, opts: { filter: ldapjs.OrFilter }, cb: (err: null, res: unknown) => void) => {
      filters.push(opts.filter);
      const res = {
        on(event: string, handler: (arg: unknown) => void) {
          if (event === 'end') handler({ status: 0 });
          return res;
        },
      };
      cb(null, res);
    });
    const service = await buildService('ldap://localhost:389');

    await expect(service.authenticate('mario)(sAMAccountName=*', 'pw')).rejects.toThrow();

    expect(filters[0].toString()).toBe('(|(sAMAccountName=mario\\29\\28sAMAccountName=\\2a)(userPrincipalName=mario\\29\\28sAMAccountName=\\2a))');
    expect(node(filters[0]).filters?.map((f) => f.value)).toEqual([
      'mario)(sAMAccountName=*',
      'mario)(sAMAccountName=*',
    ]);
  });

  it('username vuoto respinto senza contattare LDAP', async () => {
    jest.clearAllMocks();
    const service = await buildService('ldap://localhost:389');

    await expect(service.authenticate('', 'pw')).rejects.toThrow('Credenziali non valide');
    expect(ldapjs.createClient).not.toHaveBeenCalled();
  });
});
