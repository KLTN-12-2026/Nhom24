import { useMemo } from 'react';
import { Select } from 'antd';
import useProvinces from '../hooks/useProvinces';
import { foldText } from '../utils/fold';

const byName = (a, b) => a.name.localeCompare(b.name, 'vi');

function optionOf(p, withCount) {
  const empty = withCount && p.jobCount === 0;
  return {
    value: p.name,
    selectedLabel: p.name,
    search: `${p.nameSearch} ${foldText(p.name)}`,
    className: empty ? 'city-option city-option--empty' : 'city-option',
    label: (
      <span className="city-option__row">
        <span>{p.name}</span>
        {withCount && <span className="city-option__count">{p.jobCount}</span>}
      </span>
    ),
  };
}

/**
 * Ô chọn tỉnh/thành có tìm kiếm (gõ không dấu cũng khớp). Nguồn dữ liệu là GET /meta/provinces.
 * - mode="filter": kèm số tin đang tuyển; nơi chưa có tin mờ đi và xếp cuối. Có nút xóa.
 * - mode="form": chỉ chọn trong danh sách (form đăng tin, form công ty).
 * Thành phố phổ biến luôn nằm đầu danh sách.
 */
export default function CitySelect({ mode = 'filter', ...props }) {
  const { provinces, isLoading } = useProvinces();
  const filter = mode === 'filter';

  const options = useMemo(() => {
    const popular = provinces.filter((p) => p.popular);
    const remote = provinces.filter((p) => !p.popular && p.group === 'remote');
    const others = provinces.filter((p) => !p.popular && p.group !== 'remote').sort(byName);
    let groups;
    if (filter) {
      groups = [
        ['Phổ biến', popular],
        ['Tỉnh/thành khác', [...remote, ...others].filter((p) => p.jobCount > 0)],
        ['Chưa có tin', [...others, ...remote].filter((p) => p.jobCount === 0)],
      ];
    } else {
      groups = [
        ['Phổ biến', popular],
        ['Tỉnh/thành khác', others],
        ['Khác', remote],
      ];
    }
    return groups
      .filter(([, list]) => list.length)
      .map(([label, list]) => ({ label, options: list.map((p) => optionOf(p, filter)) }));
  }, [provinces, filter]);

  return (
    <Select
      showSearch
      allowClear={filter}
      loading={isLoading}
      options={options}
      optionLabelProp="selectedLabel"
      filterOption={(input, option) => foldText(option.search || '').includes(foldText(input))}
      notFoundContent="Không tìm thấy tỉnh/thành"
      popupMatchSelectWidth={false}
      {...props}
    />
  );
}
