ALTER TABLE public.term_exam_scores
  ALTER COLUMN subject_chinese DROP NOT NULL,
  ALTER COLUMN subject_english DROP NOT NULL,
  ALTER COLUMN subject_math DROP NOT NULL,
  ALTER COLUMN subject_history DROP NOT NULL,
  ALTER COLUMN subject_geography DROP NOT NULL,
  ALTER COLUMN subject_civics DROP NOT NULL,
  ALTER COLUMN subject_natural DROP NOT NULL,
  ALTER COLUMN total_score DROP NOT NULL;

COMMENT ON COLUMN public.term_exam_scores.subject_chinese IS '未登錄時允許 NULL；0 代表實際登錄 0 分';
COMMENT ON COLUMN public.term_exam_scores.subject_english IS '未登錄時允許 NULL；0 代表實際登錄 0 分';
COMMENT ON COLUMN public.term_exam_scores.subject_math IS '未登錄時允許 NULL；0 代表實際登錄 0 分';
COMMENT ON COLUMN public.term_exam_scores.subject_history IS '未登錄時允許 NULL；0 代表實際登錄 0 分';
COMMENT ON COLUMN public.term_exam_scores.subject_geography IS '未登錄時允許 NULL；0 代表實際登錄 0 分';
COMMENT ON COLUMN public.term_exam_scores.subject_civics IS '未登錄時允許 NULL；0 代表實際登錄 0 分';
COMMENT ON COLUMN public.term_exam_scores.subject_natural IS '未登錄時允許 NULL；0 代表實際登錄 0 分';
COMMENT ON COLUMN public.term_exam_scores.total_score IS '尚有科目未登錄時允許 NULL';