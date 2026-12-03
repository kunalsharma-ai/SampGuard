import mongoose from 'mongoose';
import { logger } from '../lib/logger.js';

export async function connectMongo(uri: string): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true);
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15_000 });
  logger.info('MongoDB connected');
  return mongoose;
}

export function mongoDb() {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB is not connected');
  return db;
}

export const mongoReady = () => mongoose.connection.readyState === 1;
