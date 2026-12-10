import request from 'supertest';
import { app } from '../../app';
import { connectDB, disconnectDB } from '../../config/database';
import { UserModel } from '../../models/users';
import { DepositModel } from '../../models/deposits';
import { FundModel } from '../../models/funds';
import { DreamModel } from '../../models/dreams';

const missingId = '507f1f77bcf86cd799439011';

const validUser = { name: 'Roman', email: 'roman@example.com', password: 'supersecret123' };

const clearDatabase = async () => {
  await Promise.all([
    UserModel.deleteMany({}),
    DepositModel.deleteMany({}),
    FundModel.deleteMany({}),
    DreamModel.deleteMany({}),
  ]);
};

let token = '';

const createUser = async (): Promise<string> => {
  const registered = await request(app).post('/api/v1/auth/register').send(validUser);
  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: validUser.email, password: validUser.password });
  token = login.body.token;
  return registered.body._id;
};

const api = () => {
  const withAuth = (t: request.Test) => t.set('Authorization', `Bearer ${token}`);
  return {
    get: (url: string) => withAuth(request(app).get(url)),
    post: (url: string) => withAuth(request(app).post(url)),
    put: (url: string) => withAuth(request(app).put(url)),
    delete: (url: string) => withAuth(request(app).delete(url)),
  };
};

beforeAll(async () => {
  await connectDB();
});

beforeEach(async () => {
  await clearDatabase();
});

afterAll(async () => {
  await clearDatabase();
  await disconnectDB();
});

describe('Users API', () => {
  it('GET /users/:id returns the logged-in user without the password hash', async () => {
    const id = await createUser();
    const response = await api().get(`/api/v1/users/${id}`);

    expect(response.status).toBe(200);
    expect(response.body).not.toHaveProperty('passwordHash');
  });

  it('PUT /users/:id updates the logged-in user', async () => {
    const id = await createUser();
    const response = await api().put(`/api/v1/users/${id}`).send({ name: 'Roman K' });

    expect(response.status).toBe(200);
    expect(response.body.name).toBe('Roman K');
  });

  it("DELETE /users/:id also deletes the user's data", async () => {
    const id = await createUser();
    await api().post('/api/v1/deposits').send({ userId: id, amount: 100 });
    await api().post('/api/v1/dreams').send({ userId: id, title: 'Car', targetAmount: 5000 });

    const response = await api().delete(`/api/v1/users/${id}`);

    expect(response.status).toBe(200);
    expect(await DepositModel.countDocuments({ userId: id })).toBe(0);
    expect(await DreamModel.countDocuments({ userId: id })).toBe(0);
  });
});

describe('Deposits API', () => {
  it('POST /deposits creates a deposit', async () => {
    const userId = await createUser();
    const response = await api().post('/api/v1/deposits').send({ userId, amount: 250, note: 'January' });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ userId, amount: 250, note: 'January' });
  });

  it('POST /deposits returns 403 when creating for another user', async () => {
    await createUser();
    const response = await api().post('/api/v1/deposits').send({ userId: missingId, amount: 250 });

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ message: 'You are not allowed to access this resource' });
  });

  it('POST /deposits rejects a negative amount', async () => {
    const userId = await createUser();
    const response = await api().post('/api/v1/deposits').send({ userId, amount: -10 });

    expect(response.status).toBe(400);
  });

  it("GET /deposits?userId= only returns that user's deposits", async () => {
    const userId = await createUser();
    await api().post('/api/v1/deposits').send({ userId, amount: 100 });
    await DepositModel.create({ userId: missingId, amount: 999 });

    const response = await api().get(`/api/v1/deposits?userId=${userId}`);

    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1);
    expect(response.body[0].amount).toBe(100);
  });

  it('GET /deposits rejects an invalid userId filter', async () => {
    await createUser();
    expect((await api().get('/api/v1/deposits?userId=nope')).status).toBe(400);
  });

  it('PUT and DELETE /deposits/:id edit and remove a deposit', async () => {
    const userId = await createUser();
    const created = await api().post('/api/v1/deposits').send({ userId, amount: 100 });
    const id = created.body._id;

    const updated = await api().put(`/api/v1/deposits/${id}`).send({ amount: 175 });
    expect(updated.status).toBe(200);
    expect(updated.body.amount).toBe(175);

    const deleted = await api().delete(`/api/v1/deposits/${id}`);
    expect(deleted.status).toBe(200);
    expect((await api().get(`/api/v1/deposits/${id}`)).status).toBe(404);
  });
});

describe('Funds API', () => {
  it('POST /funds creates a static fund', async () => {
    const userId = await createUser();
    const response = await api()
      .post('/api/v1/funds')
      .send({ userId, name: 'Emergency savings', type: 'static', amount: 500 });

    expect(response.status).toBe(201);
    expect(response.body.type).toBe('static');
  });

  it('POST /funds creates an interest fund', async () => {
    const userId = await createUser();
    const response = await api().post('/api/v1/funds').send({
      userId, name: 'Fixed 12m', type: 'interest', amount: 5000,
      interestRate: 3.5, startDate: '2026-01-01', durationMonths: 12,
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ interestRate: 3.5, durationMonths: 12 });
  });

  it('POST /funds rejects an interest fund without interest details', async () => {
    const userId = await createUser();
    const response = await api()
      .post('/api/v1/funds')
      .send({ userId, name: 'Fixed', type: 'interest', amount: 5000 });

    expect(response.status).toBe(400);
  });

  it('PUT /funds/:id cannot turn a static fund into an incomplete interest fund', async () => {
    const userId = await createUser();
    const created = await api()
      .post('/api/v1/funds')
      .send({ userId, name: 'Emergency', type: 'static', amount: 500 });

    const response = await api().put(`/api/v1/funds/${created.body._id}`).send({ type: 'interest' });

    expect(response.status).toBe(400);
  });

  it('PUT and DELETE /funds/:id edit and remove a fund', async () => {
    const userId = await createUser();
    const created = await api()
      .post('/api/v1/funds')
      .send({ userId, name: 'Emergency', type: 'static', amount: 500 });
    const id = created.body._id;

    const updated = await api().put(`/api/v1/funds/${id}`).send({ amount: 750 });
    expect(updated.status).toBe(200);
    expect(updated.body.amount).toBe(750);

    expect((await api().delete(`/api/v1/funds/${id}`)).status).toBe(200);
    expect((await api().delete(`/api/v1/funds/${id}`)).status).toBe(404);
  });
});

describe('Dreams API', () => {
  it('POST /dreams creates a dream that is not achieved yet', async () => {
    const userId = await createUser();
    const response = await api().post('/api/v1/dreams').send({ userId, title: 'New car', targetAmount: 15000 });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ title: 'New car', targetAmount: 15000, achieved: false });
  });

  it('PUT /dreams/:id edits a dream', async () => {
    const userId = await createUser();
    const created = await api().post('/api/v1/dreams').send({ userId, title: 'Car', targetAmount: 15000 });

    const response = await api()
      .put(`/api/v1/dreams/${created.body._id}`)
      .send({ targetAmount: 12000, achieved: true });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ targetAmount: 12000, achieved: true });
  });

  it('GET /dreams/:id returns 404 for a missing dream', async () => {
    await createUser();
    expect((await api().get(`/api/v1/dreams/${missingId}`)).status).toBe(404);
  });
});

describe('Balance, prediction and dream estimate', () => {
  const setup = async () => {
    const userId = await createUser();
    await DepositModel.create({ userId, amount: 200, date: new Date('2020-01-15') });
    await DepositModel.create({ userId, amount: 300, date: new Date('2020-02-15') });
    await FundModel.create({ userId, name: 'Emergency', type: 'static', amount: 500 });
    return userId;
  };

  it('GET /balance?userId= adds deposits and funds', async () => {
    const userId = await setup();
    const response = await api().get(`/api/v1/balance?userId=${userId}`);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      depositsTotal: 500,
      staticFundsTotal: 500,
      interestEarned: 0,
      totalBalance: 1000,
    });
  });

  it('balance updates when a deposit is edited', async () => {
    const userId = await setup();
    const deposit = await DepositModel.findOne({ userId, amount: 200 });

    await api().put(`/api/v1/deposits/${deposit?._id}`).send({ amount: 400 });
    const response = await api().get(`/api/v1/balance?userId=${userId}`);

    expect(response.body.totalBalance).toBe(1200);
  });

  it('GET /balance?userId= returns 403 for another user', async () => {
    await createUser();
    expect((await api().get(`/api/v1/balance?userId=${missingId}`)).status).toBe(403);
  });

  it('GET /balance returns 400 without a userId', async () => {
    await createUser();
    const response = await api().get('/api/v1/balance');

    expect(response.status).toBe(400);
    expect(response.body.message).toBe('Validation failed');
    expect(response.body.errors[0]).toMatchObject({ source: 'query' });
  });

  it('GET /balance returns 400 for an invalid userId', async () => {
    await createUser();
    expect((await api().get('/api/v1/balance?userId=abc')).status).toBe(400);
  });

  it('GET /predictions?userId= uses the monthlyDeposit override', async () => {
    const userId = await setup();
    const future = new Date();
    future.setUTCFullYear(future.getUTCFullYear() + 1);

    const response = await api()
      .get('/api/v1/predictions')
      .query({ userId, date: future.toISOString(), monthlyDeposit: 100 });

    expect(response.status).toBe(200);
    expect(response.body.currentBalance).toBe(1000);
    expect(response.body.predictedBalance).toBeGreaterThanOrEqual(1000 + 11 * 100);
  });

  it('GET /predictions?userId= requires a valid date', async () => {
    const userId = await setup();

    expect((await api().get(`/api/v1/predictions?userId=${userId}`)).status).toBe(400);
    expect((await api().get(`/api/v1/predictions?userId=${userId}&date=nope`)).status).toBe(400);
  });

  it('GET /predictions rejects a negative monthlyDeposit', async () => {
    const userId = await setup();

    const response = await api()
      .get('/api/v1/predictions')
      .query({ userId, date: '2030-01-01', monthlyDeposit: -5 });

    expect(response.status).toBe(400);
  });

  it('GET /predictions returns 403 for another user', async () => {
    await createUser();
    const response = await api()
      .get('/api/v1/predictions')
      .query({ userId: missingId, date: '2030-01-01' });

    expect(response.status).toBe(403);
  });

  it('GET /dreams/:id/estimate returns months remaining', async () => {
    const userId = await setup();
    const dream = await api().post('/api/v1/dreams').send({ userId, title: 'Car', targetAmount: 1500 });

    const response = await api().get(`/api/v1/dreams/${dream.body._id}/estimate?monthlyDeposit=100`);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ achievable: true, currentBalance: 1000, monthsRemaining: 5 });
    expect(response.body.estimatedDate).toEqual(expect.any(String));
  });

  it('dream estimate reports an already reachable goal', async () => {
    const userId = await setup();
    const dream = await api().post('/api/v1/dreams').send({ userId, title: 'Bike', targetAmount: 800 });

    const response = await api().get(`/api/v1/dreams/${dream.body._id}/estimate`);

    expect(response.body).toMatchObject({ achievable: true, monthsRemaining: 0 });
  });
});

describe('General API behaviour', () => {
  it('returns JSON 404 for unknown routes', async () => {
    await createUser();
    const response = await api().get('/api/v1/nothing-here');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ message: 'Route not found' });
  });

  it('returns 400 for malformed JSON', async () => {
    await createUser();
    const response = await api()
      .post('/api/v1/deposits')
      .set('Content-Type', 'application/json')
      .send('{ not json');

    expect(response.status).toBe(400);
  });
});