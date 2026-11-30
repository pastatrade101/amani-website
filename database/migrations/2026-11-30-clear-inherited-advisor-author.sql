-- The homepage "Advisor's note" record still carries the author it was imported
-- with: the previous site's founder and company. Key2africa has not said who
-- signs this note, so the name and role are cleared. The note then shows
-- unsigned, and an editor can add the right name in Homepage → Advisor's note.
--
-- Apply by pasting into the Supabase SQL editor. Safe to run more than once.

update homepage_sections
   set extra_data = coalesce(extra_data, '{}'::jsonb) - 'author_name' - 'author_role',
       updated_at = now()
 where section_key = 'advisor_note'
   and (extra_data ? 'author_name' or extra_data ? 'author_role');

-- Check: should return no rows.
select id, extra_data->>'author_name' as author_name, extra_data->>'author_role' as author_role
  from homepage_sections
 where section_key = 'advisor_note'
   and (extra_data ? 'author_name' or extra_data ? 'author_role');
