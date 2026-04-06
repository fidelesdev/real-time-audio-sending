import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';

import 'panel_session.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const PanelApp());
}

class PanelApp extends StatelessWidget {
  const PanelApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Painel RTC',
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF3D6EFF),
          brightness: Brightness.dark,
        ),
        useMaterial3: true,
      ),
      home: const PanelHomePage(),
    );
  }
}

class PanelHomePage extends StatefulWidget {
  const PanelHomePage({super.key});

  @override
  State<PanelHomePage> createState() => _PanelHomePageState();
}

class _PanelHomePageState extends State<PanelHomePage> {
  late final TextEditingController _urlController;
  late final TextEditingController _roomController;
  PanelSession? _session;

  @override
  void initState() {
    super.initState();
    _urlController = TextEditingController(text: 'http://127.0.0.1:3000');
    _roomController = TextEditingController(text: 'demo-room');
    _attachSession();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(_session?.start());
    });
  }

  void _onSessionChanged() {
    setState(() {});
  }

  void _attachSession() {
    _session?.removeListener(_onSessionChanged);
    _session?.dispose();
    final String roomRaw = _roomController.text.trim();
    _session = PanelSession(
      signalUrl: _urlController.text.trim(),
      roomId: roomRaw.isEmpty ? 'demo-room' : roomRaw,
    );
    _session!.addListener(_onSessionChanged);
  }

  Future<void> _connect() async {
    _attachSession();
    setState(() {});
    await _session?.start();
  }

  @override
  void dispose() {
    _session?.removeListener(_onSessionChanged);
    _session?.dispose();
    _urlController.dispose();
    _roomController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final PanelSession? session = _session;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Painel — áudio ao vivo'),
        actions: <Widget>[
          IconButton(
            tooltip: 'Reconectar',
            onPressed: () => unawaited(_connect()),
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Status: ${session?.statusLabel ?? '—'}',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _urlController,
              decoration: const InputDecoration(
                labelText: 'URL do signaling (Socket.IO)',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _roomController,
              decoration: const InputDecoration(
                labelText: 'Sala (roomId)',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 8),
            FilledButton.icon(
              onPressed: () => unawaited(_connect()),
              icon: const Icon(Icons.link),
              label: const Text('Conectar'),
            ),
            const SizedBox(height: 8),
            Text(
              'Emulador Android: use http://10.0.2.2:3000 na URL acima.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 16),
            SizedBox(
              height: 220,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  border: Border.all(color: Theme.of(context).dividerColor),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: session?.remoteRenderer != null
                    ? RTCVideoView(session!.remoteRenderer!)
                    : Center(
                        child: Text(
                          'Sem stream remoto ainda',
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                      ),
              ),
            ),
            const SizedBox(height: 12),
            Expanded(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: Theme.of(context).colorScheme.surfaceContainerHighest,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(8),
                  child: Text(
                    session?.logLines.join('\n') ?? '',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          fontFamily: 'monospace',
                          fontSize: 11,
                        ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
