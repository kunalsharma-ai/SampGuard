/** Decodes a JWT without verifying it (tests check claims; signature checks live in the server's own tests). */
export function decodeJwt<P = Record<string, any>>(jwt: string): { header: Record<string, any>; payload: P } {
  const [h, p] = jwt.split('.');
  if (!h || !p) throw new Error('Not a JWT');
  const part = (s: string) => {
    const pad = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
    const bin = atob(pad);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  };
  return { header: part(h), payload: part(p) as P };
}
