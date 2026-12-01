import { Select } from 'antd';
import useSkillSuggestions from './useSkillSuggestions';

// Chọn/nhập nhiều skill (gợi ý từ /meta/skills, vẫn cho nhập tự do). value / onChange là mảng tên skill.
export default function SkillSelect({ id, value, onChange, placeholder = 'Gõ để tìm kỹ năng, Enter để thêm', maxCount = 30 }) {
  const { options, setTerm } = useSkillSuggestions();
  return (
    <Select
      id={id}
      mode="tags"
      allowClear
      value={value}
      onChange={(v) => onChange?.(v.map((s) => s.trim()).filter(Boolean))}
      options={options}
      onSearch={setTerm}
      tokenSeparators={[',']}
      maxCount={maxCount}
      filterOption={false}
      placeholder={placeholder}
      style={{ width: '100%' }}
    />
  );
}
