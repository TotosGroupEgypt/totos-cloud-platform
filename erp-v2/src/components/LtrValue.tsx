import React from 'react';
import { Tooltip, message } from 'antd';
import { CopyOutlined } from '@ant-design/icons';

interface LtrValueProps {
  value: string | number;
  copyable?: boolean;
  copyLabel?: string;
  mono?: boolean;
  strong?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Unified LTR value renderer for order IDs, references, ASINs, fractions,
 * dates, and negative numbers inside an RTL Arabic interface.
 * Uses <bdi dir="ltr"> so symbols/hyphens/minus signs never flip and copying preserves exact order.
 */
export const LtrValue: React.FC<LtrValueProps> = ({
  value,
  copyable = false,
  copyLabel = 'نسخ',
  mono = false,
  strong = false,
  className = '',
  style,
}) => {
  const strVal = String(value);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(strVal);
    message.success(`تم نسخ: ${strVal}`);
  };

  return (
    <span
      className={`ltr-value-wrap ${className}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      <bdi
        dir="ltr"
        className={`tabular-nums ${mono ? 'ltr-mono' : ''}`}
        style={{
          unicodeBidi: 'isolate',
          fontWeight: strong ? 700 : undefined,
        }}
      >
        {strVal}
      </bdi>
      {copyable && (
        <Tooltip title={copyLabel}>
          <button
            type="button"
            className="ltr-copy-btn"
            aria-label={`${copyLabel} ${strVal}`}
            onClick={handleCopy}
          >
            <CopyOutlined />
          </button>
        </Tooltip>
      )}
    </span>
  );
};
