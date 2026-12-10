import request from 'supertest';
import { app } from '../../app';
import { connectDB, disconnectDB } from '../../config/database';
import { UserModel } from '../../models/users';
import { DepositModel } from '../../models/deposits';
import { RefreshTokenModel } from '../../models/refreshToken';

const alice = { name: 'Alice', email: 'alice@example.com', password: 'supersecret123' };
const bob = { name: 'Bob', email: 'bob@example.com', password: 'supersecret123' };

const clear = async () => {
  await Promise.all([UserModel.deleteMany({}), DepositModel.deleteMany({}), RefreshTokenModel.deleteMany({})]);
};

const registerAndLogin = async (user: typeof alice) => {
  const registered = await request(app).post('/api/v1/auth/register').send(user);
  const login = await request(app).post('/api/v1/auth/login').send({ email: user.email, password: user.password });
  return {
    id: registered.body._id as string,
    token: login.body.token as string,
    cookies: login.headers['set-cookie'] as unknown as string[],
  };
};

beforeAll(connectDB);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnectDB();
});

describe('Registration and login', () => {
  it('registers a user without returning the password hash', async () => {
    const res = await request(app).post('/api/v1/auth/register').send(alice);
    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty('passwordHash');
  });

  it('returns 409 for a duplicate email', async () => {
    await request(app).post('/api/v1/auth/register').send(alice);
    await UserModel.init();
    expect((await request(app).post('/api/v1/auth/register').send(alice)).status).toBe(409);
  });

  it('returns 401 for a wrong password', async () => {
    await request(app).post('/api/v1/auth/register').send(alice);
    const res = await request(app).post('/api/v1/auth/login').send({ email: alice.email, password: 'wrong-password' });
    expect(res.status).toBe(401);
  });

  it('login returns an access token and an httpOnly refresh cookie', async () => {
    const { token, cookies } = await registerAndLogin(alice);
    expect(token).toBeTruthy();
    expect(cookies[0]).toContain('refreshToken=');
    expect(cookies[0]).toContain('HttpOnly');
    expect(cookies[0]).toContain('Path=/api/v1/auth');
  });
});

describe('Protected routes', () => {
  it('returns 401 without a token', async () => {
    expect((await request(app).get('/api/v1/deposits')).status).toBe(401);
  });

  it('returns 401 with a garbage token', async () => {
    const res = await request(app).get('/api/v1/deposits').set('Authorization', 'Bearer nope');
    expect(res.status).toBe(401);
  });

  it("lists only the logged-in user's deposits by default", async () => {
    const a = await registerAndLogin(alice);
    const b = await registerAndLogin(bob);
    await DepositModel.create({ userId: a.id, amount: 10 });
    await DepositModel.create({ userId: b.id, amount: 20 });

    const res = await request(app).get('/api/v1/deposits').set('Authorization', `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].amount).toBe(10);
  });
});

describe('Ownership (403)', () => {
  it("forbids reading, editing and deleting another user's deposit", async () => {
    const a = await registerAndLogin(alice);
    const b = await registerAndLogin(bob);
    const deposit = await DepositModel.create({ userId: a.id, amount: 10 });
    const url = `/api/v1/deposits/${deposit._id}`;
    const asBob = { Authorization: `Bearer ${b.token}` };

    expect((await request(app).get(url).set(asBob)).status).toBe(403);
    expect((await request(app).put(url).set(asBob).send({ amount: 99 })).status).toBe(403);
    expect((await request(app).delete(url).set(asBob)).status).toBe(403);
    expect(await DepositModel.countDocuments({ _id: deposit._id })).toBe(1);
  });

  it('forbids listing, creating for and reading the balance of another user', async () => {
    const a = await registerAndLogin(alice);
    const b = await registerAndLogin(bob);
    const asBob = { Authorization: `Bearer ${b.token}` };

    expect((await request(app).get(`/api/v1/deposits?userId=${a.id}`).set(asBob)).status).toBe(403);
    expect((await request(app).post('/api/v1/deposits').set(asBob).send({ userId: a.id, amount: 5 })).status).toBe(403);
    expect((await request(app).get(`/api/v1/balance?userId=${a.id}`).set(asBob)).status).toBe(403);
    expect((await request(app).get(`/api/v1/users/${a.id}`).set(asBob)).status).toBe(403);
  });
});

describe('Refresh and logout', () => {
  it('issues a new access token and rotates the refresh token', async () => {
    const { cookies } = await registerAndLogin(alice);

    const first = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookies);
    expect(first.status).toBe(200);
    expect(first.body.token).toBeTruthy();

    const replay = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookies);
    expect(replay.status).toBe(401);
  });

  it('returns 401 without a refresh cookie', async () => {
    expect((await request(app).post('/api/v1/auth/refresh')).status).toBe(401);
  });

  it('logout deletes the refresh token so it no longer works', async () => {
    const { cookies } = await registerAndLogin(alice);
    expect((await request(app).post('/api/v1/auth/logout').set('Cookie', cookies)).status).toBe(204);
    expect((await request(app).post('/api/v1/auth/refresh').set('Cookie', cookies)).status).toBe(401);
  });
});