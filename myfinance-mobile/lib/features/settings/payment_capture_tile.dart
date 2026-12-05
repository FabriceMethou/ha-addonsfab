import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../bridge/background_task.dart';
import '../../bridge/payment_capture.dart';

/// "Send my payment notifications": the switch, Android's access, what is
/// waiting and how the last send went.
///
/// Turning it on without Notification access opens Android's screen for it;
/// coming back to the app re-reads the access, so the tile updates by itself.
class PaymentCaptureTile extends StatefulWidget {
  const PaymentCaptureTile({super.key});

  @override
  State<PaymentCaptureTile> createState() => _PaymentCaptureTileState();
}

class _PaymentCaptureTileState extends State<PaymentCaptureTile>
    with WidgetsBindingObserver {
  final _capture = const PaymentCapture();
  bool? _enabled;
  bool _access = false;
  int _pending = 0;
  CaptureStatus? _status;
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _load();
  }

  Future<void> _load() async {
    final enabled = await _capture.isEnabled();
    final access = await _capture.hasAccess();
    final pending = await _capture.pendingCount();
    final status = await _capture.lastStatus();
    if (!mounted) return;
    setState(() {
      _enabled = enabled;
      _access = access;
      _pending = pending;
      _status = status;
    });
  }

  Future<void> _toggle(bool on) async {
    await _capture.setEnabled(on);
    await scheduleCaptureSend(enabled: on);
    if (on && !await _capture.hasAccess()) await _capture.openAccessSettings();
    await _load();
  }

  Future<void> _sendNow() async {
    setState(() => _sending = true);
    await _capture.flush();
    if (!mounted) return;
    setState(() => _sending = false);
    await _load();
  }

  String _subtitle() {
    if (_enabled != true) {
      return 'Google Wallet, Samsung Wallet and Trade Republic: their payment '
          'notifications go to your server, to be read into lines later.';
    }
    if (!_access) {
      return 'Android has not given MyFinance access to notifications yet. '
          'Tap "Allow" and turn MyFinance on.';
    }
    final parts = <String>[
      _pending == 0
          ? 'On. Each payment is sent by itself a few seconds after it shows.'
          : 'On. $_pending waiting, sent by itself once the phone is online.',
    ];
    final s = _status;
    if (s != null) {
      final when = DateFormat.MMMd().add_Hm().format(s.at);
      parts.add(s.ok ? 'Last sent $when (${s.sent}).' : 'Last try $when failed: ${s.error}');
    }
    return parts.join(' ');
  }

  @override
  Widget build(BuildContext context) {
    final on = _enabled == true;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        SwitchListTile(
          secondary: const Icon(Icons.contactless_outlined),
          title: const Text('Send my payment notifications'),
          subtitle: Text(_subtitle()),
          value: on,
          onChanged: _enabled == null ? null : _toggle,
        ),
        if (on)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                if (!_access)
                  TextButton(
                    onPressed: () => _capture.openAccessSettings(),
                    child: const Text('Allow'),
                  ),
                TextButton(
                  onPressed: _sending ? null : _sendNow,
                  child: Text(_sending ? 'Sending…' : 'Send now'),
                ),
              ],
            ),
          ),
      ],
    );
  }
}
