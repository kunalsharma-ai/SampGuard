import { decrypt, encrypt } from './crypto.js';

/** Holds the key derived from MASTER_KEY so modules can encrypt stored secrets. */
let key: Buffer | undefined;

export function setMasterKey(k: Buffer): void {
  key = k;
}

const need = (): Buffer => {
  if (!key) throw new Error('Master key not configured');
  return key;
};

export const sealSecret = (plain: string): string => encrypt(plain, need());
export const openSecret = (sealed: string): string => decrypt(sealed, need());
