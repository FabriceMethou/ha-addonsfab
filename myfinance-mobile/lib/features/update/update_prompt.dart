import 'dart:io';

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';

import '../../bridge/app_update.dart';
import '../../core/net/api_exception.dart';

/// Offers a newer version of the app when the server has one.
///
/// At start the check runs at most once a day ([daily]); from the settings it
/// runs on demand and also says when there is nothing new.
Future<void> offerUpdate(BuildContext context, {bool daily = false}) async {
  if (daily && !await _dueToday()) return;
  final update = await const AppUpdate().check();
  if (!context.mounted) return;
  if (update == null) {
    if (!daily) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('The app is up to date')),
      );
    }
    return;
  }
  await showDialog<void>(
    context: context,
    builder: (_) => _UpdateDialog(update: update),
  );
}

Future<bool> _dueToday() async {
  final f = File('${(await getApplicationSupportDirectory()).path}/update_checked');
  final today = DateTime.now().toIso8601String().substring(0, 10);
  if (await f.exists() && (await f.readAsString()) == today) return false;
  await f.writeAsString(today);
  return true;
}

class _UpdateDialog extends StatefulWidget {
  const _UpdateDialog({required this.update});

  final AvailableUpdate update;

  @override
  State<_UpdateDialog> createState() => _UpdateDialogState();
}

class _UpdateDialogState extends State<_UpdateDialog> {
  double? _progress;
  bool _busy = false;
  String? _error;
  bool _needsPermission = false;

  Future<void> _install() async {
    setState(() {
      _busy = true;
      _error = null;
      _progress = 0;
    });
    try {
      final outcome = await const AppUpdate().downloadAndInstall(
        widget.update,
        onProgress: (p) => mounted ? setState(() => _progress = p) : null,
      );
      if (!mounted) return;
      if (outcome == 'permission') {
        setState(() {
          _busy = false;
          _needsPermission = true;
        });
      } else {
        Navigator.of(context).pop();
      }
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = e.message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final mb = (widget.update.size / (1024 * 1024)).toStringAsFixed(0);
    return AlertDialog(
      title: Text('Update ${widget.update.versionName} available'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('A new version of MyFinance is on your server ($mb MB).'),
          if (_needsPermission) ...[
            const SizedBox(height: 12),
            const Text('Android asks to allow installing apps from MyFinance: '
                'turn it on, come back, and tap Install again.'),
          ],
          if (_busy) ...[
            const SizedBox(height: 16),
            LinearProgressIndicator(value: _progress),
          ],
          if (_error != null) ...[
            const SizedBox(height: 12),
            Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ],
        ],
      ),
      actions: [
        TextButton(
          onPressed: _busy ? null : () => Navigator.of(context).pop(),
          child: const Text('Later'),
        ),
        FilledButton(
          onPressed: _busy ? null : _install,
          child: const Text('Install'),
        ),
      ],
    );
  }
}
