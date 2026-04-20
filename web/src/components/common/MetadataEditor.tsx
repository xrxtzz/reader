import { useState } from 'react';

interface Field {
  key: string;
  label: string;
  value: string;
  type?: 'text' | 'textarea' | 'number';
}

interface Props {
  title: string;
  fields: Field[];
  onSave: (data: Record<string, string>) => Promise<void>;
  onClose: () => void;
  onRefresh?: () => Promise<void>;
  refreshing?: boolean;
  metadataSource?: string;
}

export default function MetadataEditor({ title, fields, onSave, onClose, onRefresh, refreshing, metadataSource }: Props) {
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(fields.map((f) => [f.key, f.value || '']))
  );
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(values);
      onClose();
    } catch {
      // keep modal open on error
    } finally {
      setSaving(false);
    }
  };

  const inputClass = 'w-full bg-gray-700 text-white border border-gray-600 rounded px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none';

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-gray-800 rounded-xl border border-gray-700 w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="p-5 border-b border-gray-700 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">{title}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-white text-xl">&times;</button>
        </div>
        <div className="p-5 space-y-4">
          {fields.map((field) => (
            <div key={field.key}>
              <label className="block text-gray-400 text-sm mb-1">{field.label}</label>
              {field.type === 'textarea' ? (
                <textarea
                  value={values[field.key] || ''}
                  onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}
                  className={inputClass + ' h-24 resize-none'}
                />
              ) : (
                <input
                  type={field.type || 'text'}
                  value={values[field.key] || ''}
                  onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}
                  className={inputClass}
                />
              )}
            </div>
          ))}
          {metadataSource && (
            <p className="text-gray-500 text-xs">元数据来源: {metadataSource}</p>
          )}
        </div>
        <div className="p-5 border-t border-gray-700 flex items-center justify-between">
          <div>
            {onRefresh && (
              <button
                onClick={onRefresh}
                disabled={refreshing}
                className="px-4 py-1.5 bg-green-700 text-white rounded text-sm hover:bg-green-600 transition disabled:opacity-50"
              >
                {refreshing ? '抓取中...' : '自动抓取'}
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-1.5 bg-gray-700 text-gray-300 rounded text-sm hover:bg-gray-600 transition">
              取消
            </button>
            <button onClick={handleSave} disabled={saving} className="px-4 py-1.5 bg-blue-600 text-white rounded text-sm hover:bg-blue-700 transition disabled:opacity-50">
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
