# HOMLYO stock photography

Representative photographs used on marketing pages (homepage, category
tiles, guides). They are **never** shown as, or attached to, a real listing:
listing photos always come from the person who listed the property.

## Folder layout

```
apartments/  villas/  houses/  luxury/  plots-lands/  commercial/
gated-communities/  new-projects/  interiors/  exteriors/
```

## Adding a photo

1. Only use images whose licence allows commercial web use without
   permission requests, for example the Unsplash Licence
   (https://unsplash.com/license) or the Pexels Licence
   (https://www.pexels.com/license/). Do not use "Unsplash+" or any paid or
   editorial-only image, or any image showing identifiable people or
   trademarks.
2. Resize to at most 1600 px wide and save as `.webp` (quality ~78) in the
   matching folder. Name it `<category>-<short-description>.webp`.
3. Add an entry to `frontend/src/site/media/photos.js` with the source
   page URL, photographer, licence name and URL, and the download date.
   An image without a complete entry is not shown (the page falls back to
   the labelled illustration).

## Status

48 photographs added on 2026-12-09. Each is CC0 / public domain or CC BY
(no ShareAlike, no NonCommercial), found through Openverse
(https://openverse.org) and checked by eye for identifiable people,
trademarks and relevance. All were resized (max 1600 px) and converted to
WebP; that change is stated in the credit record. The site shows no photo
credits anywhere, so only CC0 photos may be registered in `photos.js`; the
CC BY files listed below are on disk but unused. Listing photos never come
from this folder.

Categories still without a photo fall back to the labelled illustration.
Concept photos (documents, keys, for-sale, investment, caution, measure, phone, city-*) sit beside the text they
illustrate; each was checked to match that text and to imply no service HOMLYO does not offer.
Each photo wider than 800 px also has a `-800.webp` copy for small screens
(same licence; served through `srcset`).

| File | Author | Licence | Source |
|---|---|---|---|
| `villas/villas-modern-pool.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5907779/photo-image-public-domain-free-cc0) |
| `villas/villas-house-pool.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/6023165/photo-image-public-domain-house-summer) |
| `luxury/luxury-modern-villa.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/6043060/photo-image-public-domain-plant-house) |
| `luxury/luxury-architecture.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5907441/photo-image-light-public-domain-house) |
| `apartments/apartments-mid-rise.webp` | Ximonic (Simo Räsänen) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [source](https://commons.wikimedia.org/w/index.php?curid=105964105) |
| `interiors/interiors-living-minimal.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5927318/photo-image-public-domain-minimalist-house) |
| `interiors/interiors-living-room.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5927053/photo-image-frame-light-public-domain) |
| `interiors/interiors-kitchen.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5912749/image-public-domain-kitchen-interior) |
| `interiors/interiors-bedroom.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5920688/photo-image-public-domain-house-home) |
| `houses/houses-suburban.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/6023013/photo-image-public-domain-house-free) |
| `houses/houses-family-house.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5913733/image-public-domain-plants-house) |
| `houses/houses-estate-street.webp` | Kerry Raymond | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [source](https://commons.wikimedia.org/w/index.php?curid=137365786) |
| `gated-communities/gated-communities-estate-road.webp` | Kerry Raymond | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [source](https://commons.wikimedia.org/w/index.php?curid=137365787) |
| `new-projects/new-projects-site-cranes.webp` | User:Sushiya | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [source](https://commons.wikimedia.org/w/index.php?curid=4485142) |
| `commercial/commercial-workspace.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/3282138/free-photo-image-living-room-office-space-couch) |
| `commercial/commercial-office-block.webp` | Leo-setä | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | [source](https://commons.wikimedia.org/w/index.php?curid=8318916) |
| `plots-lands/plots-lands-fenced-field.webp` | East Park | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [source](https://commons.wikimedia.org/w/index.php?curid=56118018) |
| `plots-lands/plots-lands-vacant-urban.webp` | Syced | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/deed.en) | [source](https://commons.wikimedia.org/w/index.php?curid=106625631) |
| `plots-lands/plots-lands-walled-plot.webp` | Yun Huang Yong from Harbord, Australia | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | [source](https://commons.wikimedia.org/w/index.php?curid=140102251) |
| `exteriors/exteriors-mumbai-skyline.webp` | Vidur Malhotra | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/deed.en/) | [source](https://commons.wikimedia.org/w/index.php?curid=107335261) |
| `exteriors/exteriors-navi-mumbai.webp` | Anurupa Chowdhury | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [source](https://commons.wikimedia.org/w/index.php?curid=12834302) |
| `exteriors/exteriors-city-towers.webp` | Yamatyu | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [source](https://commons.wikimedia.org/w/index.php?curid=188502000) |
| `apartments/apartments-lakeside-towers.webp` | MBH | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [source](https://commons.wikimedia.org/wiki/Special:Redirect/page/186104510) |
| `apartments/apartments-high-rise.webp` | MBH | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [source](https://commons.wikimedia.org/w/index.php?curid=185482536) |
| `apartments/apartments-complex.webp` | MBH | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [source](https://commons.wikimedia.org/wiki/Special:Redirect/page/186105481) |
| `houses/houses-kerala-heritage.webp` | Bigul Malayi | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://wordpress.org/photos/photo/8846a27db9/) |
| `interiors/interiors-dining-room.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5925977/photo-image-frame-light-public-domain) |
| `interiors/interiors-home-staircase.webp` | jubybivin | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://wordpress.org/photos/photo/3646b01489/) |
| `interiors/interiors-bathroom.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/6042774/photo-image-public-domain-house-home) |
| `documents/documents-signing-contract.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5917619/signing-contract-free-public-domain-cc0-photo) |
| `documents/documents-signing-papers.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5927308/photo-image-paper-public-domain-hand) |
| `documents/documents-man-signing.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5904897/photo-image-public-domain-hand-person) |
| `keys/keys-key-in-door.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/6022351/key-door-lock-free-public-domain-cc0-photo) |
| `for-sale/for-sale-sold-sign.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5962395/free-public-domain-cc0-photo) |
| `investment/investment-coin-stacks.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/7647035/vector-gold-illustrations-public-domain) |
| `city-pune/city-pune-skyline.webp` | Baikare Sandip | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://wordpress.org/photos/photo/18465d1037/) |
| `city-mumbai/city-mumbai-juhu-sunset.webp` | Parth Vaswani | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://wordpress.org/photos/photo/720667d0b4/) |
| `caution/caution-magnifier.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5904368/photo-image-public-domain-black-newspaper)
| `measure/measure-tape-measure.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5922152/photo-image-public-domain-free) |
| `measure/measure-floor-plan.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/6333227/image-background-public-domain-illustrations) |
| `city-kolkata/city-kolkata-howrah-bridge.webp` | Khokan Sardar | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://wordpress.org/photos/photo/84363a5271/) |
| `city-delhi/city-delhi-india-gate.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5906484/free-india-gate-image-public-domain-cc0-photo) |
| `city-hyderabad/city-hyderabad-charminar.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/3296519/free-photo-image-castle-charminar-animal) |
| `city-chennai/city-chennai-government-museum.webp` | deekshith03 | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://wordpress.org/photos/photo/2236a27f65/) |
| `phone/phone-hands-phone.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5942108/free-public-domain-cc0-photo) |
| `phone/phone-calendar-on-phone.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5970051/calendar-check) |
| `phone/phone-hand-phone.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5916125/image-background-phone-public-domain) |
| `city-bengaluru/city-bengaluru-vidhana-soudha.webp` | vipinvicky | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://wordpress.org/photos/photo/3165be0609/) |
| `gated-communities/gated-communities-estate-close.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/6043002/photo-image-public-domain-free) |
| `gated-communities/gated-communities-aerial-homes.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5925785/photo-image-public-domain-houses-homes) |
| `new-projects/new-projects-tower-cranes.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/3305488/free-photo-image-construction-buildings-cc0) |
| `new-projects/new-projects-crane-site.webp` | rawpixel | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.rawpixel.com/image/5922898/photo-image-background-public-domain-free) |
| `apartments/apartments-balconies-dusk.webp` | Image Catalog | [CC0 1.0 (public domain)](https://creativecommons.org/publicdomain/zero/1.0/) | [source](https://www.flickr.com/photos/132795455@N08/22835862241) |
