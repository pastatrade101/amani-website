import { asyncHandler } from '../utils/async-handler';
import { AppError } from '../utils/api-response';
import { isStaffRequest } from '../utils/staff';
import {
  createRecord,
  getRecordById,
  getRecordBySlug,
  listRecords,
  softDeleteRecord,
  updateRecord
} from '../utils/supabase-helpers';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const select = '*, blog_categories(id,name,slug)';
/** What a card or a sitemap line needs: no article body, so listings stay light. */
const cardSelect =
  'id,title,slug,excerpt,featured_image_url,author_name,status,published_at,created_at,updated_at,category_id,blog_categories(id,name,slug)';

// Visitors only ever get published articles (newest first by publication); the
// CMS, with a verified staff token, also sees drafts, ordered by when written.
export const listBlogPosts = asyncHandler(async (req, res) => {
  const staff = isStaffRequest(req);
  return listRecords(req, res, {
    table: 'blog_posts',
    select: req.query.view === 'card' ? cardSelect : select,
    searchColumns: ['title', 'excerpt', 'content', 'author_name'],
    statusColumn: 'status',
    defaultStatus: 'published',
    orderBy: staff ? 'created_at' : 'published_at',
    filters: ['category_id']
  });
});

export const getBlogPost = asyncHandler(async (req, res) => {
  const key = req.params.slug;
  const staff = isStaffRequest(req);
  if (uuidPattern.test(key)) {
    if (!staff) throw new AppError('Record not found.', 404);
    return getRecordById(res, 'blog_posts', key, select);
  }
  return getRecordBySlug(res, 'blog_posts', key, select, staff ? {} : { status: 'published' });
});

export const createBlogPost = asyncHandler(async (req, res) => {
  return createRecord(req, res, 'blog_posts', req.body, { slugSource: 'title' });
});

export const updateBlogPost = asyncHandler(async (req, res) => {
  return updateRecord(req, res, 'blog_posts', req.params.id, req.body, { slugSource: 'title' });
});

export const deleteBlogPost = asyncHandler(async (req, res) => {
  return softDeleteRecord(res, 'blog_posts', req.params.id);
});
