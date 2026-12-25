import React, { useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { recordAutofillValue, smartAutofill } from '../core/database';
import type {
  AutofillConfirmationRequest,
  CustomFieldDefinition,
  CustomFieldScope,
  CustomFieldType,
  CustomFieldValueRecord,
  ScreenId,
} from '../types/system';

interface CustomFieldsSectionProps {
  screenId: ScreenId;
  tabId: string;
  activeChildCode?: string;
  customFields: CustomFieldDefinition[];
  customFieldValues: CustomFieldValueRecord[];
  onAddCustomField: (def: Omit<CustomFieldDefinition, 'id' | 'createdAt'>) => void;
  onUpdateCustomFieldValue: (fieldId: string, entityKey: string, value: string) => void;
  onRequestAutofillConfirm: (req: AutofillConfirmationRequest) => void;
  onNotify: (message: string) => void;
}

const FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: 'نص',
  number: 'رقم',
  date: 'تاريخ',
  select: 'قائمة منسدلة',
  image: 'صورة',
};

export const CustomFieldsSection: React.FC<CustomFieldsSectionProps> = ({
  screenId,
  tabId,
  activeChildCode,
  customFields,
  customFieldValues,
  onAddCustomField,
  onUpdateCustomFieldValue,
  onRequestAutofillConfirm,
  onNotify,
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [label, setLabel] = useState('');
  const [fieldType, setFieldType] = useState<CustomFieldType>('text');
  const [optionsText, setOptionsText] = useState('');
  const [scope, setScope] = useState<CustomFieldScope>('all_children');
  const [targetChildCode, setTargetChildCode] = useState(activeChildCode ?? '');

  const visibleFields = customFields.filter((f) => {
    if (f.screenId !== screenId || f.tabId !== tabId) return false;
    if (f.scope === 'single_child' && activeChildCode) {
      return f.targetChildCode === activeChildCode;
    }
    return true;
  });

  const entityKey = activeChildCode || 'global';

  const getFieldValue = (fieldId: string): string => {
    const found = customFieldValues.find(
      (v) => v.fieldId === fieldId && v.entityKey === entityKey
    );
    return found?.value ?? '';
  };

  const handleCreateField = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) {
      onNotify('يرجى كتابة اسم الحقل الجديد.');
      return;
    }

    const parsedOptions =
      fieldType === 'select'
        ? optionsText
            .split(/[،,]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    if (fieldType === 'select' && (!parsedOptions || parsedOptions.length === 0)) {
      onNotify('يرجى إدخال خيارات القائمة المنسدلة مفصولة بفاصلة.');
      return;
    }

    if (scope === 'single_child' && !targetChildCode.trim()) {
      onNotify('يرجى تحديد كود الطفل عند اختيار حقل لطفل واحد.');
      return;
    }

    onAddCustomField({
      screenId,
      tabId,
      label: trimmed,
      type: fieldType,
      options: parsedOptions,
      scope,
      targetChildCode: scope === 'single_child' ? targetChildCode.trim().toUpperCase() : undefined,
    });

    setLabel('');
    setOptionsText('');
    setIsAdding(false);
    onNotify('تمت إضافة الحقل الجديد بنجاح مع الحفاظ على جميع الحقول السابقة.');
  };

  const handleImageUpload = (fieldId: string, file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateCustomFieldValue(fieldId, entityKey, reader.result);
        onNotify('تم حفظ الصورة في الحقل المخصص.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAutofillClick = (field: CustomFieldDefinition) => {
    const current = getFieldValue(field.id);
    const key = `cf_${field.label}`;
    const res = smartAutofill(
      key,
      field.label,
      current,
      onRequestAutofillConfirm,
      (val) => {
        onUpdateCustomFieldValue(field.id, entityKey, val);
        onNotify(`تم تطبيق الملء التلقائي لحقل "${field.label}".`);
      }
    );
    if (res.status === 'no_history') {
      onNotify('لا توجد قيم محفوظة مسبقاً لهذا الحقل بعد.');
    }
  };

  return (
    <section className="no-print flex flex-col gap-3">
      <div className="toolbar mb-0">
        <h3 className="dash-c-title">الحقول المخصصة للتبويب</h3>
        <button
          type="button"
          onClick={() => setIsAdding((prev) => !prev)}
          className="btn btn-soft btn-sm"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isAdding ? 'إخفاء نموذج الإضافة' : 'إضافة حقل جديد'}</span>
        </button>
      </div>

      {isAdding && (
        <form
          onSubmit={handleCreateField}
          className="card flex flex-col gap-3"
        >
          <div className="f-field">
            <label className="f-label">اسم الحقل الجديد</label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="اكتب اسم الحقل المطلوب إضافته"
              className="f-ctrl"
            />
          </div>

          <div className="f-field">
            <label className="f-label">نوع الحقل</label>
            <select
              value={fieldType}
              onChange={(e) => setFieldType(e.target.value as CustomFieldType)}
              className="f-ctrl"
            >
              <option value="text">نص</option>
              <option value="number">رقم</option>
              <option value="date">تاريخ</option>
              <option value="select">قائمة منسدلة</option>
              <option value="image">صورة</option>
            </select>
          </div>

          {fieldType === 'select' && (
            <div className="f-field">
              <label className="f-label">
                خيارات القائمة المنسدلة (مفصولة بفاصلة)
              </label>
              <input
                type="text"
                value={optionsText}
                onChange={(e) => setOptionsText(e.target.value)}
                placeholder="مثال: صباحي، مسائي"
                className="f-ctrl"
              />
            </div>
          )}

          <div className="f-field">
            <label className="f-label">نطاق التطبيق</label>
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name={`scope_${screenId}_${tabId}`}
                  checked={scope === 'all_children'}
                  onChange={() => setScope('all_children')}
                />
                <span>كل الأطفال / السجل العام</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name={`scope_${screenId}_${tabId}`}
                  checked={scope === 'single_child'}
                  onChange={() => setScope('single_child')}
                />
                <span>طفل واحد محدد بالكود</span>
              </label>
            </div>
          </div>

          {scope === 'single_child' && (
            <div className="f-field">
              <label className="f-label">كود الطفل (مثال: C-001)</label>
              <input
                type="text"
                value={targetChildCode}
                onChange={(e) => setTargetChildCode(e.target.value)}
                placeholder="C-001"
                className="f-ctrl font-mono-tabular"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="btn btn-sec btn-sm"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="btn btn-suc btn-sm"
            >
              حفظ الحقل الجديد
            </button>
          </div>
        </form>
      )}

      {visibleFields.length > 0 && (
        <div className="cards-stack">
          {visibleFields.map((field) => {
            const value = getFieldValue(field.id);
            return (
              <div
                key={field.id}
                className="card gap-2"
              >
                <div className="card-header">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold full-name-display">
                      {field.label}
                    </span>
                    <span className="badge b-neu">
                      {FIELD_TYPE_LABELS[field.type]} ·{' '}
                      {field.scope === 'single_child'
                        ? `طفل محدد (${field.targetChildCode})`
                        : 'عام للجميع'}
                    </span>
                  </div>
                  {(field.type === 'text' || field.type === 'number' || field.type === 'date') && (
                    <button
                      type="button"
                      onClick={() => handleAutofillClick(field)}
                      className="btn btn-soft btn-sm"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>ملء تلقائي</span>
                    </button>
                  )}
                </div>

                {field.type === 'text' && (
                  <input
                    type="text"
                    value={value}
                    onChange={(e) => onUpdateCustomFieldValue(field.id, entityKey, e.target.value)}
                    onBlur={(e) => recordAutofillValue(`cf_${field.label}`, e.target.value)}
                    className="f-ctrl"
                  />
                )}

                {field.type === 'number' && (
                  <input
                    type="number"
                    value={value}
                    onChange={(e) => onUpdateCustomFieldValue(field.id, entityKey, e.target.value)}
                    onBlur={(e) => recordAutofillValue(`cf_${field.label}`, e.target.value)}
                    className="f-ctrl font-mono-tabular"
                  />
                )}

                {field.type === 'date' && (
                  <input
                    type="date"
                    value={value}
                    onChange={(e) => onUpdateCustomFieldValue(field.id, entityKey, e.target.value)}
                    onBlur={(e) => recordAutofillValue(`cf_${field.label}`, e.target.value)}
                    className="f-ctrl font-mono-tabular"
                  />
                )}

                {field.type === 'select' && (
                  <select
                    value={value}
                    onChange={(e) => onUpdateCustomFieldValue(field.id, entityKey, e.target.value)}
                    className="f-ctrl"
                  >
                    <option value="">اختر...</option>
                    {(field.options ?? []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                )}

                {field.type === 'image' && (
                  <div className="flex flex-col gap-2">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleImageUpload(field.id, e.target.files?.[0] ?? null)}
                      className="text-xs"
                    />
                    {value && (
                      <img
                        src={value}
                        alt={field.label}
                        className="w-32 h-32 object-cover rounded border"
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
