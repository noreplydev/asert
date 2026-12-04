/** Proves the person logging in owns the email. The email OTP becomes an implementation of this. */
export interface LoginChallenge {
  verify(email: string, code: string | undefined): Promise<boolean>;
}

/** No proof at all: anyone can log in as any email, and so spend the AI credit. Placeholder until the email OTP. */
export const acceptAnyEmail: LoginChallenge = {
  verify: async () => true,
};
