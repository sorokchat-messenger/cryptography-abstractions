export interface ISigning {
  sign(plaintext: string, secret: string): Promise<string>;
  verify(plaintext: string, signing: string, secret: string): Promise<boolean>;
}
