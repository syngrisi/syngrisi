export const waitUntil = async (cb: () => Promise<boolean>, retries: number = 6, interval: number = 700): Promise<boolean> => {
    for (let retry = 0; retry < retries; retry += 1) {
        if (await cb()) return true;
        await new Promise((resolve) => setTimeout(resolve, interval));
    }
    return cb();
};
