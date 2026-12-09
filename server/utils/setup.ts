import { userTable } from '../database/schema';

/** True as long as no account exists (first launch). */
export const isSetupNeeded = async () => (await useDrizzle().$count(userTable)) === 0;
