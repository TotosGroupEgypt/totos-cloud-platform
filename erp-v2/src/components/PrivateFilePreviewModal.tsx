import React, { useEffect, useState } from 'react';
import { Alert, Modal, Spin, Typography } from 'antd';
import { LockOutlined } from '@ant-design/icons';
import { erpApi } from '../services/api';

const { Text } = Typography;

interface PrivateFilePreviewModalProps {
  fileId: string | null;
  title?: string;
  onClose: () => void;
}

export const PrivateFilePreviewModal: React.FC<PrivateFilePreviewModalProps> = ({
  fileId,
  title = 'معاينة إيصال خاص',
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('');

  useEffect(() => {
    if (!fileId) {
      setBlobUrl(null);
      setError(null);
      return;
    }
    let active = true;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);

    erpApi
      .fetchPrivateFileBlobUrl(fileId)
      .then(({ url, mimeType: mt }) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setBlobUrl(url);
        setMimeType(mt);
      })
      .catch((err) => {
        if (active) setError(err?.message || 'تعذّر تحميل الملف الخاص');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [fileId]);

  return (
    <Modal
      open={Boolean(fileId)}
      onCancel={onClose}
      footer={null}
      width={680}
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <LockOutlined style={{ color: '#f97316' }} />
          <span>{title}</span>
          <Text type="secondary" style={{ fontSize: 12 }}>
            (مستند خاص محمي بالصلاحيات)
          </Text>
        </span>
      }
      destroyOnClose
    >
      {loading && (
        <div style={{ textAlign: 'center', padding: 48 }}>
          <Spin size="large" tip="جارٍ التحقق من الصلاحيات وتحميل المستند..." />
        </div>
      )}
      {error && <Alert type="error" showIcon message={error} />}
      {!loading && !error && blobUrl && (
        <div style={{ textAlign: 'center' }}>
          {mimeType.includes('pdf') ? (
            <iframe
              src={blobUrl}
              title={title}
              style={{ width: '100%', height: 500, border: 'none', borderRadius: 8 }}
            />
          ) : (
            <img
              src={blobUrl}
              alt={title}
              style={{
                maxWidth: '100%',
                maxHeight: '70vh',
                borderRadius: 8,
                objectFit: 'contain',
              }}
            />
          )}
        </div>
      )}
    </Modal>
  );
};
