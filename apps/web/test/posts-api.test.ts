import { describe, expect, it } from 'vitest';
import { ApiProblemError } from '../src/lib/api-client';
import { formatAuthorRoleVi, formatPostsProblem, formatPostStatusVi } from '../src/lib/posts-api';

describe('posts-api formatters', () => {
  it('formats post statuses and author roles in Vietnamese', () => {
    expect(formatPostStatusVi('PUBLISHED')).toBe('Đã đăng');
    expect(formatPostStatusVi('PENDING')).toContain('Chờ');
    expect(formatPostStatusVi('APPROVED')).toBe('Đã duyệt');
    expect(formatPostStatusVi('REJECTED')).toBe('Đã từ chối');

    expect(formatAuthorRoleVi('BUSINESS')).toBe('Doanh nghiệp');
    expect(formatAuthorRoleVi('ADMIN')).toBe('Quản trị viên');
    expect(formatAuthorRoleVi('MEMBER')).toBeNull();
  });

  it('maps problem slugs to clear Vietnamese messages', () => {
    const forbidden = new ApiProblemError({
      type: 'https://ai-travel-planner.example/problems/forbidden',
      title: 'Forbidden',
      status: 403,
      detail: 'Business only',
    });
    expect(formatPostsProblem(forbidden, 'Lỗi')).toContain('không có quyền');

    const notPending = new ApiProblemError({
      type: 'https://ai-travel-planner.example/problems/post-not-pending',
      title: 'Post is not pending review',
      status: 409,
      detail: 'Already decided',
    });
    expect(formatPostsProblem(notPending, 'Lỗi')).toContain('đã được xử lý');
  });
});
