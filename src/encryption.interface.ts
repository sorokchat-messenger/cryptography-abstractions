export interface IEncryption<Options> {
  encrypt(plaintext: string, key: string, options: Options): Promise<string>;
  decrypt(ciphertext: string, key: string, options: Options): Promise<string>;
}
