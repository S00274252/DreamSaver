import express, { Application, NextFunction, Request, Response } from "express";
import userRoutes from './routes/users';
import depositRoutes from './routes/deposits';
import fundRoutes from './routes/funds';
import dreamRoutes from './routes/dreams';
import { loggerMiddleware } from "./middleware/logger.middleware";
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './config/swagger';
import cors from 'cors';
import financeRoutes from './routes/finance';
import authRoutes from './routes/auth';
import { authenticateJWT } from './middleware/auth.middleware';
import cookieParser from 'cookie-parser';
import { env } from './config/env';

export const app: Application = express();

app.use(cors({ origin: env.clientOrigin, credentials: true }));
app.use(cookieParser());

app.use(express.json());
app.use(loggerMiddleware);

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', authenticateJWT, userRoutes);
app.use('/api/v1/deposits', authenticateJWT, depositRoutes);
app.use('/api/v1/funds', authenticateJWT, fundRoutes);
app.use('/api/v1/dreams', authenticateJWT, dreamRoutes);
app.use('/api/v1', financeRoutes);

app.use(
    '/api-docs',
    swaggerUi.serve,
    swaggerUi.setup(swaggerSpec)
);

app.use((_req: Request, res: Response) => {
    res.status(404).json({ message: 'Route not found' });
});

app.use((error: { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
    if (error.type === 'entity.parse.failed') {
        res.status(400).json({ message: 'Malformed JSON in request body' });
        return;
    }
    console.error(error);
    res.status(error.status ?? 500).json({ message: 'Internal server error' });
});
