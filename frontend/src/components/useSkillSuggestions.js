import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { searchSkills } from '../api/meta';

/** Gợi ý skill từ /meta/skills (debounce 250ms). Trả { options, setTerm } cho AutoComplete / Select */
export default function useSkillSuggestions() {
  const [term, setTerm] = useState('');
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 250);
    return () => clearTimeout(t);
  }, [term]);

  const { data } = useQuery({
    queryKey: ['skills', debounced],
    queryFn: () => searchSkills(debounced),
    enabled: debounced.length > 0,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  return { options: (data || []).map((name) => ({ value: name, label: name })), setTerm };
}
