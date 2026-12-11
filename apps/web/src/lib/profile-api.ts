import { apiFetch, type ApiFetchOptions } from './api-client';

export const INTEREST_OPTIONS = [
  { id: 'history', label: 'Lịch sử', hint: 'Bảo tàng, di tích lịch sử' },
  { id: 'culture', label: 'Văn hóa', hint: 'Di sản, lễ hội, đời sống văn hóa' },
  { id: 'art', label: 'Nghệ thuật', hint: 'Triển lãm, mỹ thuật, workshop' },
  { id: 'architecture', label: 'Kiến trúc', hint: 'Công trình cổ & hiện đại' },
  { id: 'religion', label: 'Tâm linh', hint: 'Chùa, nhà thờ, miếu cổ' },
  { id: 'nature', label: 'Thiên nhiên', hint: 'Công viên, không gian xanh' },
  { id: 'photography', label: 'Chụp ảnh', hint: 'Góc check-in, phong cảnh đẹp' },
  { id: 'food', label: 'Ẩm thực', hint: 'Nhà hàng, món ngon đặc trưng' },
  { id: 'street_food', label: 'Ẩm thực đường phố', hint: 'Quán vỉa hè, khu ăn vặt' },
  { id: 'cafe', label: 'Cà phê', hint: 'Quán cà phê, trà, bánh ngọt' },
  { id: 'nightlife', label: 'Về đêm', hint: 'Rooftop, phố đi bộ, quán mở khuya' },
  { id: 'shopping', label: 'Mua sắm', hint: 'Chợ, trung tâm thương mại, cửa hàng' },
  { id: 'entertainment', label: 'Giải trí', hint: 'Trò chơi, rạp, hoạt động sôi động' },
  { id: 'local_life', label: 'Đời sống địa phương', hint: 'Chợ dân sinh, khu phố bản địa' },
  { id: 'family', label: 'Gia đình', hint: 'Phù hợp đi cùng trẻ nhỏ & người lớn' },
  { id: 'music', label: 'Âm nhạc', hint: 'Nhạc sống, acoustic, biểu diễn' },
  { id: 'view', label: 'Ngắm cảnh', hint: 'Tầm nhìn toàn cảnh, ven sông, hoàng hôn' },
] as const;

export type InterestTag = (typeof INTEREST_OPTIONS)[number]['id'];

export interface UserProfile {
  userId: string;
  interests: InterestTag[];
}

export type ProfileApiConfig = Pick<ApiFetchOptions, 'baseUrl' | 'fetchImpl'>;

const ALLOWED_SET = new Set<string>(INTEREST_OPTIONS.map((item) => item.id));

export function isInterestTag(value: string): value is InterestTag {
  return ALLOWED_SET.has(value);
}

export function toggleInterest(current: InterestTag[], tag: InterestTag): InterestTag[] {
  if (current.includes(tag)) {
    return current.filter((item) => item !== tag);
  }
  return [...current, tag];
}

export async function getMyProfile(
  accessToken: string,
  config?: ProfileApiConfig,
): Promise<UserProfile> {
  const data = await apiFetch<{ userId: string; interests: string[] }>('/v1/me/profile', {
    method: 'GET',
    accessToken,
    ...config,
  });
  return {
    userId: data.userId,
    interests: data.interests.filter(isInterestTag),
  };
}

export async function updateMyProfile(
  accessToken: string,
  interests: InterestTag[],
  config?: ProfileApiConfig,
): Promise<UserProfile> {
  const unique = Array.from(new Set(interests));
  const data = await apiFetch<{ userId: string; interests: string[] }>('/v1/me/profile', {
    method: 'PUT',
    accessToken,
    body: { interests: unique },
    ...config,
  });
  return {
    userId: data.userId,
    interests: data.interests.filter(isInterestTag),
  };
}
