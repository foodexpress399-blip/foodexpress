import { Request, Response, NextFunction } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { customerProfiles, users } from '../db/schema.ts';
import { eq } from 'drizzle-orm';

export interface DbUserRecord {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string;
  role: string;
  avatarUrl: string | null;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: DbUserRecord;
}

export async function getOrCreateDbUser(decoded: DecodedIdToken): Promise<DbUserRecord> {
  const email = decoded.email || `${decoded.uid}@foodexpress.local`;
  const fullName = decoded.name || email.split('@')[0] || 'Food Express User';
  const avatarUrl = decoded.picture || null;

  const inserted = await db
    .insert(users)
    .values({
      uid: decoded.uid,
      email,
      fullName,
      avatarUrl,
      role: 'customer',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email,
        fullName,
        avatarUrl,
      },
    })
    .returning();

  const userRow = inserted[0];

  // Ensure customer profile exists
  const existingProfile = await db
    .select()
    .from(customerProfiles)
    .where(eq(customerProfiles.userId, userRow.id))
    .limit(1);

  if (existingProfile.length === 0) {
    const code = `FE${userRow.id}${Math.floor(100 + Math.random() * 899)}`;
    await db
      .insert(customerProfiles)
      .values({
        userId: userRow.id,
        walletBalance: 500,
        loyaltyPoints: 150,
        referralCode: code,
      })
      .onConflictDoNothing();
  }

  return userRow;
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    req.dbUser = await getOrCreateDbUser(decoded);
    next();
  } catch (error) {
    console.error('Firebase token verification failed:', error);
    return res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
};

export const optionalAuth = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split('Bearer ')[1];
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      req.user = decoded;
      req.dbUser = await getOrCreateDbUser(decoded);
    } catch {
      // Proceed unauthenticated for public endpoints
    }
  }
  next();
};
