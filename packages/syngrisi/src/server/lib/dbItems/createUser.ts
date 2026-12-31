/* eslint-disable @typescript-eslint/no-explicit-any */

import { createUser as createUserService } from '@services/user.service';

export async function createUser(params: any): Promise<any> {
    return createUserService(params);
}
