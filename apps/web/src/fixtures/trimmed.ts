// Saved API responses trimmed to the fields the stories read. The fixture fields are checked against the response type.

/** `T` with every field, however deep, optional. */
export type Trimmed<T> = T extends readonly (infer I)[] ? Trimmed<I>[] : T extends object ? { [K in keyof T]?: Trimmed<T[K]> } : T;

export const trimmed = <T>(answer: Trimmed<T>): T => answer as T;
