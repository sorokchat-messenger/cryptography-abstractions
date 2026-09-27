export interface PasswordEncoder {
    encode(plaintext: string): Promise<string>;
    verify(plaintext: string, encodedPassword: string): Promise<boolean>;
}