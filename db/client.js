import postgres from 'postgres';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required');
}

export const sql = postgres(databaseUrl, {
  max: 10,
});

export async function closeDb() {
  await sql.end({ timeout: 5 });
}
