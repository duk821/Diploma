// Interface-ээр inject хийх provider-уудын token (TS interface runtime-д байхгүй тул).
export const CONFIG = Symbol('CONFIG')
export const DATABASE = Symbol('DATABASE')
export const LOGIN_LIMITER = Symbol('LOGIN_LIMITER')
export const FILE_STORAGE = Symbol('FILE_STORAGE')
export const MAILER = Symbol('MAILER')
export const AI_DEEP = Symbol('AI_DEEP')
