/**
 * Moves the blog of the previous WordPress site into the CMS: its topics
 * (blog categories) and its 30 articles, each under the slug and topic in
 * scripts/wordpress-blog-plan.json, with its publication date, its SEO title
 * and description from the old page, and its photo in the media library.
 *
 * Article text is taken out of the old Elementor pages (see
 * wordpress-blog/elementor.ts) and passes the CMS's own sanitiser. Links to old
 * pages are pointed at their new addresses through the site's redirect map
 * (apps/frontend/src/lib/legacy-redirect-map.ts), so no link goes through a redirect.
 *
 * Dry run (default — reads the old site and the database, writes nothing):
 *   npm run content:wordpress-blog
 *   npm run content:wordpress-blog -- --out /tmp/wp-blog     (also saves each cleaned article and preview.json)
 * Write topics, photos and articles (an article whose slug exists is left alone):
 *   npm run content:wordpress-blog -- --apply
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { supabase } from '../config/supabase';
import { generateResponsiveVariants, uploadImageToStorage } from '../services/upload.service';
import { sanitizeRichText } from '../utils/rich-text';
import { cleanElementorArticle, decodeEntities, excerptFrom, stripEmoji, tidyTitle, type LinkRewriter } from './wordpress-blog/elementor';

type Plan = {
  source: string;
  categories: Array<{ slug: string; name: string; description: string }>;
  posts: Array<{ wp_id: number; slug: string; category: string }>;
};
type WpPost = {
  id: number;
  slug: string;
  link: string;
  date_gmt: string;
  title: { rendered: string };
  content: { rendered: string };
  featured_media: number;
};
type WpMedia = { id: number; source_url: string; alt_text?: string; mime_type?: string };

const arg = (flag: string) => {
  const index = process.argv.indexOf(flag);
  return index > -1 ? process.argv[index + 1] : undefined;
};
const apply = process.argv.includes('--apply');
const outDir = arg('--out');
const root = path.resolve(__dirname, '../..');
const planPath = arg('--plan') ?? path.join(root, 'scripts/wordpress-blog-plan.json');
const mapPath = arg('--map') ?? path.resolve(root, '../frontend/src/lib/legacy-redirect-map.ts');
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; Key2africa site migration)' };

const fetchText = async (url: string, timeout = 90_000) => {
  const response = await fetch(url, { headers: UA, signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response.text();
};

/** The same normalisation the website applies to old addresses. */
const normalise = (pathname: string) => {
  let value = pathname;
  try {
    value = decodeURIComponent(value);
  } catch {
    /* keep as typed */
  }
  value = `/${value.toLowerCase()}`.replace(/\/{2,}/g, '/');
  if (!/\.[a-z0-9]+$/.test(value) && !value.endsWith('/')) value += '/';
  return value;
};

/** Reads the generated redirect map (one `"old": "new"` line per address). */
const readRedirectMap = async (file: string) => {
  const map: Record<string, string | null> = {};
  for (const match of (await readFile(file, 'utf8')).matchAll(/^\t("(?:[^"\\]|\\.)*"): ("(?:[^"\\]|\\.)*"|null),$/gm)) {
    map[JSON.parse(match[1])] = JSON.parse(match[2]);
  }
  if (!Object.keys(map).length) throw new Error(`No redirects found in ${file}.`);
  return map;
};

// Pages of the new site an old link may already name.
const OWN_PAGES = new Set(['/', '/tours/', '/stays/', '/destinations/', '/blog/', '/about/', '/contact/', '/safari-guide/', '/plan-my-trip/']);

const linkRewriter = (map: Record<string, string | null>, oldHost: string, misses: Map<string, number>): LinkRewriter => (href) => {
  if (/^(?:mailto|tel):/i.test(href)) return href;
  if (href.startsWith('#')) return null; // anchors into the old page layout
  let url: URL;
  try {
    url = new URL(href, `https://${oldHost}`);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  if (url.hostname.replace(/^www\./, '') !== oldHost.replace(/^www\./, '')) return url.href;
  if (url.pathname.startsWith('/wp-content/')) return null;
  const key = normalise(url.pathname);
  const target = Object.hasOwn(map, key) ? map[key] : OWN_PAGES.has(key) ? key.replace(/(.)\/$/, '$1') : undefined;
  if (target) return target;
  misses.set(url.pathname, (misses.get(url.pathname) ?? 0) + 1);
  return null;
};

/** The SEO title and description an old page carried in its <head>. */
const oldPageMeta = async (link: string) => {
  try {
    const html = await fetchText(link, 60_000);
    const title = decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim();
    const description = decodeEntities(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(html)?.[1] ??
        /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i.exec(html)?.[1] ??
        ''
    )
      .replace(/\s+/g, ' ')
      .trim();
    // The site name is added by the new pages themselves.
    return { title: tidyTitle(title.replace(/\s*[-|–]\s*Key2\s?africa[^|–-]*$/i, '')), description: stripEmoji(description).replace(/\s+/g, ' ').trim() };
  } catch {
    return { title: '', description: '' };
  }
};

const pool = async <T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      for (let i = next++; i < items.length; i = next++) results[i] = await work(items[i]);
    })
  );
  return results;
};

const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' };

const run = async () => {
  const plan: Plan = JSON.parse(await readFile(planPath, 'utf8'));
  const redirects = await readRedirectMap(mapPath);
  const oldHost = new URL(plan.source).hostname;
  const api = `${plan.source.replace(/\/+$/, '')}/wp-json/wp/v2`;

  console.log(`Reading ${plan.posts.length} articles from ${plan.source}…`);
  const fields = 'id,slug,link,date_gmt,title,content,featured_media';
  const posts: WpPost[] = JSON.parse(await fetchText(`${api}/posts?per_page=100&status=publish&_fields=${fields}&include=${plan.posts.map((p) => p.wp_id).join(',')}`));
  const byId = new Map(posts.map((post) => [post.id, post]));
  const missing = plan.posts.filter((p) => !byId.has(p.wp_id));
  if (missing.length) throw new Error(`Not on the old site any more: ${missing.map((p) => p.wp_id).join(', ')}`);

  const mediaIds = [...new Set(posts.map((post) => post.featured_media).filter(Boolean))];
  const media: WpMedia[] = mediaIds.length
    ? JSON.parse(await fetchText(`${api}/media?per_page=100&include=${mediaIds.join(',')}&_fields=id,source_url,alt_text,mime_type`))
    : [];
  const mediaById = new Map(media.map((item) => [item.id, item]));
  const metas = await pool(plan.posts, 4, (entry) => oldPageMeta(byId.get(entry.wp_id)!.link));

  // What the CMS already holds (read only).
  const { data: existingCategories, error: categoryError } = await supabase.from('blog_categories').select('id,slug');
  if (categoryError) throw new Error(`Unable to read blog categories: ${categoryError.message}`);
  const { data: existingPosts, error: postError } = await supabase
    .from('blog_posts')
    .select('slug')
    .in('slug', plan.posts.map((p) => p.slug))
    .is('deleted_at', null);
  if (postError) throw new Error(`Unable to read blog posts: ${postError.message}`);
  const categoryIds = new Map((existingCategories ?? []).map((row) => [String(row.slug), String(row.id)]));
  const takenSlugs = new Set((existingPosts ?? []).map((row) => String(row.slug)));

  const misses = new Map<string, number>();
  const rewrite = linkRewriter(redirects, oldHost, misses);
  const articles = plan.posts.map((entry, i) => {
    const post = byId.get(entry.wp_id)!;
    const title = tidyTitle(post.title.rendered);
    const cleaned = cleanElementorArticle(post.content.rendered, title, rewrite);
    const content = sanitizeRichText(cleaned.html);
    const photo = mediaById.get(post.featured_media);
    const meta = metas[i];
    const words = content.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
    return {
      entry,
      wpLink: post.link,
      row: {
        title,
        slug: entry.slug,
        excerpt: excerptFrom(content),
        content,
        status: 'published' as const,
        author_name: null,
        meta_title: meta.title && meta.title.toLowerCase() !== title.toLowerCase() ? meta.title : null,
        meta_description: meta.description || null,
        og_image_url: null,
        published_at: `${post.date_gmt}Z`
      },
      // The featured photo, or else the first photo in the article.
      photo: photo
        ? { url: photo.source_url, alt: decodeEntities(photo.alt_text ?? '').trim() || title, key: `media-${photo.id}` }
        : cleaned.image
          ? { url: cleaned.image.src, alt: cleaned.image.alt || title, key: cleaned.image.src }
          : null,
      words,
      sections: cleaned.headings,
      dropped: cleaned.dropped
    };
  });

  for (const [i, article] of articles.entries()) {
    const state = takenSlugs.has(article.row.slug) ? 'exists, left alone' : apply ? 'will be written' : 'would be written';
    console.log(`[${String(i + 1).padStart(2)}/${articles.length}] ${article.entry.category}/${article.row.slug} — ${article.words} words, ${article.sections} sections, ${article.photo ? 'photo' : 'NO PHOTO'}; ${state}`);
    if (!article.row.meta_description) console.log('        no meta description on the old page; the excerpt will be used');
  }
  if (misses.size) {
    console.log(`Links to old pages with no new address (kept as plain text):`);
    for (const [href, count] of misses) console.log(`  ${href} ×${count}`);
  }

  if (outDir) {
    await mkdir(outDir, { recursive: true });
    for (const article of articles) await writeFile(path.join(outDir, `${article.row.slug}.html`), `<!-- ${article.wpLink}\n${article.dropped.join('\n')} -->\n${article.row.content}\n`);
    const now = new Date().toISOString();
    const preview = {
      categories: plan.categories.map((category, sort_order) => ({ id: `preview-${category.slug}`, ...category, status: 'published', sort_order, created_at: now, updated_at: now })),
      posts: articles.map((article) => ({
        id: `preview-${article.entry.wp_id}`,
        ...article.row,
        featured_image_url: article.photo?.url ?? null,
        category_id: `preview-${article.entry.category}`,
        blog_categories: (() => {
          const category = plan.categories.find((c) => c.slug === article.entry.category)!;
          return { id: `preview-${category.slug}`, name: category.name, slug: category.slug };
        })(),
        created_at: now,
        updated_at: now
      }))
    };
    await writeFile(path.join(outDir, 'preview.json'), JSON.stringify(preview, null, 1));
    console.log(`Saved the cleaned articles and preview.json in ${outDir}.`);
  }

  if (!apply) {
    console.log('Dry run — nothing was written. Add --apply to write the topics, photos and articles.');
    return;
  }

  // Topics.
  for (const [sort_order, category] of plan.categories.entries()) {
    if (categoryIds.has(category.slug)) continue;
    const { data, error } = await supabase
      .from('blog_categories')
      .insert({ name: category.name, slug: category.slug, description: category.description, status: 'published', sort_order })
      .select('id')
      .single();
    if (error || !data) throw new Error(`Topic ${category.slug} not saved: ${error?.message}`);
    categoryIds.set(category.slug, String(data.id));
    console.log(`Topic ${category.slug} created.`);
  }

  // Photos: each old photo once, through the same path as an editor's upload.
  const uploaded = new Map<string, string>();
  const photoUrl = async (photo: NonNullable<(typeof articles)[number]['photo']>) => {
    if (uploaded.has(photo.key)) return uploaded.get(photo.key)!;
    const fileName = `blog-${path.basename(new URL(photo.url).pathname)}`.toLowerCase();
    const { data: known } = await supabase.from('media_library').select('file_url').eq('file_name', fileName).is('deleted_at', null).limit(1);
    if (known?.[0]?.file_url) {
      uploaded.set(photo.key, String(known[0].file_url));
      return String(known[0].file_url);
    }
    const response = await fetch(photo.url, { headers: UA, signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`${response.status} for ${photo.url}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    const mimetype = MIME[path.extname(fileName).slice(1)] ?? response.headers.get('content-type') ?? 'image/jpeg';
    const upload = { fieldname: 'file', originalname: fileName, encoding: '7bit', mimetype, size: buffer.length, buffer } as unknown as Express.Multer.File;
    const result = await uploadImageToStorage(upload, 'media');
    const { data: row, error } = await supabase
      .from('media_library')
      .insert({
        alt_text: photo.alt,
        caption: null,
        file_name: fileName,
        file_path: result.path,
        file_size: result.size,
        file_type: 'image',
        file_url: result.url,
        thumbnail_path: result.thumbnailPath ?? null,
        thumbnail_url: result.thumbnailUrl ?? null,
        mime_type: result.mimeType,
        width: result.width ?? null,
        height: result.height ?? null,
        aspect_ratio: result.aspectRatio ?? null,
        blurhash: result.blurhash ?? null,
        dominant_color: result.dominantColor ?? null
      })
      .select('id')
      .single();
    if (error || !row) throw new Error(`Photo ${fileName} not saved: ${error?.message}`);
    await generateResponsiveVariants(String(row.id), result.processedBuffer, 'media', result.path);
    uploaded.set(photo.key, result.url);
    return result.url;
  };

  let written = 0;
  let failed = 0;
  for (const article of articles) {
    if (takenSlugs.has(article.row.slug)) continue;
    try {
      const featured_image_url = article.photo ? await photoUrl(article.photo) : null;
      const { error } = await supabase.from('blog_posts').insert({ ...article.row, featured_image_url, category_id: categoryIds.get(article.entry.category) ?? null });
      if (error) throw new Error(error.message);
      written += 1;
      console.log(`Written: ${article.entry.category}/${article.row.slug}`);
    } catch (error) {
      failed += 1;
      console.warn(`FAILED ${article.row.slug}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  console.log(`Done. ${written} articles written, ${failed} failed. The API caches lists for a few minutes; new articles show once it refreshes.`);
  if (failed) process.exitCode = 1;
};

run().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
