/**
 * `GET /api/factory/<id>/worker-icon?worker=<worker id>`: the picture a worker has of its own
 * (`x-ofs.ui.icon: ./icon.svg` in its file), as an image.
 *
 * A request names a worker and never a path. Which file it is, that it lies in the worker's own
 * folder below no symlink, its kind and its size are `workerIcon`'s (`src/resolve/worker-icon.ts`),
 * which the factory's map asks too. An SVG may hold a script: the page draws it as an image, where
 * none runs, and `sendPicture` has a policy under which none runs when the address is opened by
 * itself.
 */
import {
  MAX_PICTURE_BYTES,
  pictureType,
  workerIcon,
} from "../../../resolve/worker-icon.js";
import type { UiContext } from "../context.js";
import { effectiveFactory } from "../effective-factory.js";
import { HttpError, sendPicture } from "../http.js";
import type { Route } from "../routes.js";
import { entry, readListed } from "./files.js";

async function ownPicture(ctx: UiContext, id: string, asked: string | null) {
  const factory = await effectiveFactory(ctx, entry(ctx, id));
  const worker = Object.values(factory?.workers ?? {}).find(
    (one) => one.id === asked,
  );
  const picture = factory && worker && workerIcon(factory.root, worker).picture;
  const type = picture && pictureType(picture);
  if (!factory || !worker || !picture || !type)
    throw new HttpError(404, "this worker has no picture of its own");
  const name = `workers/${worker.id}/${picture}`;
  return { type, bytes: readListed(factory.root, name, MAX_PICTURE_BYTES) };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/worker-icon$/,
    handle: async ({ ctx, params, url, res }) => {
      const { type, bytes } = await ownPicture(
        ctx,
        params["id"] ?? "",
        url.searchParams.get("worker"),
      );
      sendPicture(res, type, bytes);
      return undefined;
    },
  },
];
