import { connectDB, disconnectDB } from './config/database';
import { UserModel } from './models/users';
import { DepositModel } from './models/deposits';
import { FundModel } from './models/funds';
import { DreamModel } from './models/dreams';
import { hashPassword } from './utils/password';

const users = [
  { name: 'Roman Demo', email: 'roman@dreamsaver.test', password: 'Password123!' },
  { name: 'Borys Demo', email: 'borys@dreamsaver.test', password: 'Password123!' },
];

const seed = async (): Promise<void> => {
  await connectDB();
  for (const u of users) {
    if (await UserModel.exists({ email: u.email })) { console.log(`Skipping ${u.email}`); continue; }
    const user = await UserModel.create({ name: u.name, email: u.email, passwordHash: await hashPassword(u.password) });
    await DepositModel.insertMany([
      { userId: user._id, amount: 200, date: new Date('2026-01-31'), note: 'January savings' },
      { userId: user._id, amount: 250, date: new Date('2026-02-28'), note: 'February savings' },
    ]);
    await FundModel.insertMany([{ userId: user._id, name: 'Emergency fund', type: 'static', amount: 1500 }]);
    await DreamModel.insertMany([{ userId: user._id, title: 'New laptop', targetAmount: 2000 }]);
    console.log(`Created ${u.email}`);
  }
  await disconnectDB();
};
seed().catch((e) => { console.error(e); process.exit(1); });