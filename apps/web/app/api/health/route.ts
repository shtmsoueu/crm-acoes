import { obterSaude } from '@/lib/saude';

export const dynamic = 'force-dynamic';

export async function GET() {
  const saude = await obterSaude();
  return Response.json(saude, { status: saude.status === 'ok' ? 200 : 503 });
}
