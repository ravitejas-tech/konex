-- An approval is of the exact text that was reviewed: editing an approved post sends it back to review.
-- Fires on every update, from the browser (which may only write the content columns) and from the API.
create or replace function private.social_posts_reset_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'approved' and new.status = 'approved' and (
    new.copy is distinct from old.copy
    or new.visual_brief is distinct from old.visual_brief
    or new.hashtags is distinct from old.hashtags
    or new.format is distinct from old.format
  ) then
    new.status := 'in_review';
    new.approved_by := '';
    new.approved_at := null;
  end if;
  return new;
end;
$$;

create trigger reset_approval_on_edit
before update on public.social_posts
for each row execute function private.social_posts_reset_approval();

-- AI-written entries cannot be scheduled or published until every one of their posts has a human approval.
create or replace function private.calendar_entries_require_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.ai_generated and new.status in ('scheduled', 'published') and exists (
    select 1
    from public.social_posts p
    where p.entry = new.id and p.status not in ('approved', 'scheduled', 'published')
  ) then
    raise exception 'An AI-written entry needs a human to approve every post before it can be scheduled or published.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger require_post_approval
before update on public.calendar_entries
for each row execute function private.calendar_entries_require_approval();
