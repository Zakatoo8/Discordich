import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { createApp } from './app.js';
const db = new PrismaClient();
const app = await createApp(db);
const port=Number(process.env.API_PORT??3001);
await app.listen({host:'0.0.0.0',port});
const shutdown=async()=>{await app.close();await db.$disconnect();process.exit(0)};
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
