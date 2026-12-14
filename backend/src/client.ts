import {PrismaClient} from '@prisma/client';
import config from './config/config';

// add prisma to the NodeJS global type
interface CustomNodeJsGlobal extends Global {
    prisma: PrismaClient;
}

// Prevent multiple instances of Prisma Client in development
declare const global: CustomNodeJsGlobal;

// Product saves (sizes, barcodes, opening stock) can pass the 5 s default on slower machines
const prisma =
    global.prisma || new PrismaClient({transactionOptions: {maxWait: 10_000, timeout: 20_000}});

if (config.env === 'development') global.prisma = prisma;

export default prisma;
