# Using the API

Every request needs an API key. Sign in to the [dashboard](https://image-api-playground.vercel.app/dashboard) with GitHub and create one, then keep it in your terminal:

```sh
KEY=your-api-key
```

The server sleeps when nobody is using it, so the first request can take about a minute.

Send an image. You get a job back straight away, and a worker processes it in the background.

```sh
curl -H "Authorization: Bearer $KEY" \
  -F file=@photo.jpg -F width=800 -F format=webp https://codewithsupra-image-api-o5ba.onrender.com/v1/jobs
curl -H "Authorization: Bearer $KEY" https://codewithsupra-image-api-o5ba.onrender.com/v1/jobs/<id>
```

Or send its web address instead of a file:

```sh
curl https://codewithsupra-image-api-o5ba.onrender.com/v1/jobs \
  -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -d '{ "url": "https://example.com/photo.jpg", "width": 800, "format": "webp" }'
```

When `status` is `completed`, `output.url` is a download link that works for 15 minutes. Check the job again for a fresh one.

For small images, add `?wait=true` to get the finished job in one request. If it takes over 10 seconds, you get the usual `202` and can check back.

Originals are deleted after 24 hours and results after 7 days.

| Option            | Values                        | If left out                                   |
| ----------------- | ----------------------------- | --------------------------------------------- |
| `width`, `height` | 1 to 4096                     | original size                                 |
| `fit`             | `inside`, `cover`, `contain`  | `inside`: keeps proportions, without cropping |
| `format`          | `jpeg`, `png`, `webp`, `avif` | same as the original                          |
| `quality`         | 1 to 100                      | 80, or 50 for AVIF. PNG stays lossless        |

- `cover` crops to fill the size and `contain` adds padding. Both need `width` and `height`.
- Any `quality` on a PNG reduces it to 256 colours. The exact value makes little difference.
- Files can be up to 10 MB and 25 megapixels. Images are never enlarged.
- AVIF can be up to 6 megapixels, both in and out, because it needs far more memory. Without this limit, one large image could stop the 512 MB server.
- Metadata, including location, is removed. Animated images keep only their first frame.

## Credits

A free account gets 100 credits a month. Each job costs one credit, refunded if the job fails. With none left, you get `402 Payment Required`. Each account can send 60 images a minute.

```sh
curl -H "Authorization: Bearer $KEY" https://codewithsupra-image-api-o5ba.onrender.com/v1/account
```

To resend a request safely, for example after a lost connection, give it a unique `Idempotency-Key` header. Sending the same request with the same key returns the original job without charging again. If that job failed, use a new key to try again.

Errors always look like `{ "error": { "code": "...", "message": "..." } }`.
