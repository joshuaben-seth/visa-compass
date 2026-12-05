import { pathwayImage } from '@/routes/api/pathways/helpers/images.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import { endpoint, method } from '@/routes/api/shared/request.ts';

const handle = endpoint({ public: true }, async ({ request, env, ctx, params }) => {
  method(request, ['GET']);
  const image = params.image?.match(/^([0-9a-f]{64})\.jpg$/);
  if (!image) throw new HttpError(404, 'Image unavailable.');
  return pathwayImage(request, env, image[1], ctx);
});

export const loader = handle;
