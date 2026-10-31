export interface IKeyGenerator {
    generate(bytesCount: number): Promise<string>;
}