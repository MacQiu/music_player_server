import { useState } from 'react';
import { IoClose, IoWifi, IoCheckmarkCircle, IoCloseCircle, IoQrCode } from 'react-icons/io5';
import Header from '../components/Header';
import QrScannerModal from '../components/QrScannerModal';
import { useNav } from '../navigation/Navigator';
import { useData } from '../contexts/DataContext';
import { getBaseUrl, getApiToken, saveApiToken, ping } from '../api/client';
import { applyPairing, type PairingPayload } from '../utils/pairing';
import { Colors } from '../constants/theme';

export default function SettingsScreen() {
  const { back } = useNav();
  const { checkOnline, refreshAll } = useData();
  const [paired, setPaired] = useState(!!getApiToken() || !!getBaseUrl());
  const [scanning, setScanning] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<boolean | null>(null);

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      await ping();
      setTestResult(true);
    } catch {
      setTestResult(false);
    }
    setTesting(false);
  };

  const handleScanned = async (payload: PairingPayload) => {
    setScanning(false);
    await applyPairing(payload);
    setPaired(true);
    const ok = await checkOnline();
    setTestResult(ok);
    if (ok) refreshAll();
  };

  const handleUnpair = async () => {
    await saveApiToken('');
    setPaired(false);
    setTestResult(null);
  };

  return (
    <>
      <Header title="Settings" right={<button className="icon-btn" onClick={back}><IoClose size={24} /></button>} />
      <div className="modal-body" style={{ padding: 16 }}>
        <div style={{
          padding: '12px 14px',
          borderRadius: 10,
          background: 'rgba(255,255,255,0.05)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}>
          <div style={{ fontSize: 13 }}>
            <div style={{ fontWeight: 600 }}>Device Pairing</div>
            <div style={{ color: paired ? Colors.success : Colors.textMuted, fontSize: 12 }}>
              {paired ? 'Paired' : 'Not paired'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn-soft" onClick={() => setScanning(true)}>
              <IoQrCode size={16} />
              <span>Scan QR</span>
            </button>
            {paired && (
              <button className="btn-soft" onClick={handleUnpair}>Unpair</button>
            )}
          </div>
        </div>

        <div className="settings-actions">
          <button className="btn-soft" onClick={handleTest} disabled={testing}>
            <IoWifi size={16} />
            <span>{testing ? 'Testing...' : 'Test Connection'}</span>
          </button>
        </div>

        {testResult === true && (
          <div className="result-row" style={{ color: Colors.success }}>
            <IoCheckmarkCircle size={20} /><span>Connection successful</span>
          </div>
        )}
        {testResult === false && (
          <div className="result-row" style={{ color: Colors.danger }}>
            <IoCloseCircle size={20} /><span>Connection failed</span>
          </div>
        )}

        <div className="settings-note">
          Songs you download stay on this device and play without the server.
          Play counts recorded offline sync automatically when the server is reachable again.
        </div>
      </div>
      {scanning && <QrScannerModal onScanned={handleScanned} onClose={() => setScanning(false)} />}
    </>
  );
}
