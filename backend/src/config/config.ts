import {z} from 'zod';
import dotenv from 'dotenv';
dotenv.config();

const originsOf = (list?: string) => (list ?? '').split(',').map((origin) => origin.trim()).filter(Boolean);

const envVarsSchema = z.object({
    NODE_ENV: z.enum(['production', 'development', 'test']),
    PORT: z.coerce.number().default(3000),
    TZ: z
        .string()
        .default('Asia/Kolkata')
        .refine((tz) => {
            try {
                return !!new Intl.DateTimeFormat('en', {timeZone: tz});
            } catch {
                return false;
            }
        }, 'TZ is not a known time zone')
        .describe('time zone for calendar days: bill dates, day close, number series'),
    JWT_SECRET: z.string().describe('JWT secret key'),
    JWT_ACCESS_EXPIRATION_MINUTES: z.coerce
        .number()
        .describe('minutes after which access tokens expire'),
    JWT_REFRESH_EXPIRATION_DAYS: z.coerce
        .number()
        .default(30)
        .describe('days after which refresh tokens expire'),
    JWT_RESET_PASSWORD_EXPIRATION_MINUTES: z.coerce
        .number()
        .default(10)
        .describe('minutes after which reset password token expires'),
    JWT_VERIFY_EMAIL_EXPIRATION_MINUTES: z.coerce
        .number()
        .default(10)
        .describe('minutes after which verify email token expires'),
    SMTP_HOST: z.string().optional().describe('server that will send the emails'),
    SMTP_PORT: z.coerce.number().optional().describe('port to connect to the email server'),
    SMTP_USERNAME: z.string().optional().describe('username for email server'),
    SMTP_PASSWORD: z.string().optional().describe('password for email server'),
    EMAIL_FROM: z.string().optional().describe('the from field in the emails sent by the app'),
    CORS_ORIGINS: z
        .string()
        .optional()
        .describe('comma-separated list of allowed origins for CORS'),
    FRONTEND_URL: z
        .string()
        .optional()
        .describe('base URL of the frontend, used in password reset emails'),
    STORE_URL: z
        .string()
        .optional()
        .describe('base URL of the customer store, used in its password reset emails'),
    HOSTED_BACKEND_URL: z
        .union([z.string().trim().url('HOSTED_BACKEND_URL must be a full address, e.g. https://files.example.com'), z.literal('')])
        .optional()
        .describe('file server that keeps uploaded photos; empty stores them in public/uploads'),
    TRUST_PROXY: z
        .string()
        .optional()
        .describe('number of proxies in front of the API; empty when clients connect directly'),
    RAZORPAY_KEY_ID: z.string().optional().describe('Razorpay key id (rzp_test_... or rzp_live_...)'),
    RAZORPAY_KEY_SECRET: z.string().optional().describe('Razorpay key secret'),
    ANTHROPIC_API_KEY: z
        .string()
        .optional()
        .describe('Claude API key for reading product details from a photo; empty turns the AI fill off'),
    ONLINE_STORE_ENABLED: z
        .enum(['true', 'false'])
        .default('false')
        .describe('true serves the customer website API (/store); off for now'),
}).superRefine((env, ctx) => {
    // An empty list lets any website call the API (app.ts), which is only fine on a developer machine
    if (env.NODE_ENV === 'production' && !originsOf(env.CORS_ORIGINS).length) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['CORS_ORIGINS'],
            message: 'CORS_ORIGINS is required in production: list the frontend addresses, comma-separated',
        });
    }
    // Production names its own file server; nothing is sent to a server nobody chose
    if (env.NODE_ENV === 'production' && !env.HOSTED_BACKEND_URL) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['HOSTED_BACKEND_URL'],
            message: 'HOSTED_BACKEND_URL is required in production: the file server that keeps uploaded photos',
        });
    }
});

const parseEnvVars = () => {
    try {
        // Parse and validate process.env with the Zod schema
        const envVars = envVarsSchema.parse(process.env);
        return envVars;
    } catch (error: unknown) {
        if (error instanceof Error) {
            throw new Error(`Config validation error: ${error.message}`);
        } else {
            throw new Error('Config validation error: Unknown error');
        }
    }
};

const envVars = parseEnvVars();
// A shop's day is an Indian day, not the host's (servers usually run on UTC)
process.env.TZ = envVars.TZ;

export default {
    env: envVars.NODE_ENV,
    port: envVars.PORT,
    jwt: {
        secret: envVars.JWT_SECRET,
        accessExpirationMinutes: envVars.JWT_ACCESS_EXPIRATION_MINUTES,
        refreshExpirationDays: envVars.JWT_REFRESH_EXPIRATION_DAYS,
        resetPasswordExpirationMinutes: envVars.JWT_RESET_PASSWORD_EXPIRATION_MINUTES,
        verifyEmailExpirationMinutes: envVars.JWT_VERIFY_EMAIL_EXPIRATION_MINUTES,
    },
    email: {
        smtp: {
            host: envVars.SMTP_HOST,
            port: envVars.SMTP_PORT,
            auth: {
                user: envVars.SMTP_USERNAME,
                pass: envVars.SMTP_PASSWORD,
            },
        },
        from: envVars.EMAIL_FROM,
    },
    frontendUrl: envVars.FRONTEND_URL?.replace(/\/$/, ''),
    storeUrl: envVars.STORE_URL?.replace(/\/$/, ''),
    // Empty: uploads are stored in public/uploads and served by this API
    hostedUploadUrl: envVars.HOSTED_BACKEND_URL?.replace(/\/+$/, '') || undefined,
    // Only trust X-Forwarded-For when a known proxy sits in front; otherwise
    // clients could fake their IP and dodge the login rate limit
    trustProxy: envVars.TRUST_PROXY ? Number(envVars.TRUST_PROXY) : false,
    razorpay: {
        keyId: envVars.RAZORPAY_KEY_ID || undefined,
        keySecret: envVars.RAZORPAY_KEY_SECRET || undefined,
    },
    cors: {
        origins: originsOf(envVars.CORS_ORIGINS),
    },
    anthropicApiKey: envVars.ANTHROPIC_API_KEY || undefined,
    onlineStoreEnabled: envVars.ONLINE_STORE_ENABLED === 'true',
};
