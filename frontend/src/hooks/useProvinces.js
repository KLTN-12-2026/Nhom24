import { useQuery } from '@tanstack/react-query';
import { getProvinces } from '../api/meta';

/** Danh sách tỉnh/thành chuẩn kèm số tin đang tuyển (GET /meta/provinces) */
export default function useProvinces() {
  const { data, isLoading } = useQuery({
    queryKey: ['meta', 'provinces'],
    queryFn: getProvinces,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  return { provinces: data || [], isLoading };
}
