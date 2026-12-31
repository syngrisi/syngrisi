/* eslint-disable @typescript-eslint/no-explicit-any */

import { Test } from '@models';
import { requireVisual } from '../visual';

export async function createTest(params: any): Promise<any> {
    return requireVisual().insert(Test, params);
}
