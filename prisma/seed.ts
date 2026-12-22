import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
const db = new PrismaClient();
const roles = [
 {key:'owner',title:'Владелец',rank:1000,permissions:['*']},
 {key:'chief_admin',title:'Главный администратор',rank:800,permissions:['members.read','roles.manage','bans.manage','bridge.manage','voice.manage','audit.read','ai.summarize']},
 {key:'admin',title:'Администратор',rank:600,permissions:['members.read','roles.assign','bans.manage','bridge.manage','voice.manage','audit.read','ai.summarize']},
 {key:'moderator',title:'Модератор',rank:400,permissions:['members.read','bans.manage','voice.manage']},
 {key:'vip',title:'VIP',rank:100,permissions:[]},
 {key:'user',title:'Пользователь',rank:0,permissions:[]}
];
async function main() {
  for (const role of roles) {
    await db.role.upsert({ where: { key: role.key }, update: role, create: role });
  }
  console.log('Roles seeded');
}

main()
  .catch((error) => {
    console.error('Role seeding failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
