export interface IHashing {
  hash(plaintext: string): Promise<string>;
}
