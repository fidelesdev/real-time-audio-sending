import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:mediasfu_mediasoup_client/mediasfu_mediasoup_client.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;

import 'signaling.dart';

Future<void> _waitForSocketConnected(io.Socket socket) {
  if (socket.connected) {
    return Future<void>.value();
  }
  final Completer<void> completer = Completer<void>();
  late final void Function(dynamic) onConnect;
  late final void Function(dynamic) onError;
  onConnect = (_) {
    socket.off('connect', onConnect);
    socket.off('connect_error', onError);
    if (!completer.isCompleted) {
      completer.complete();
    }
  };
  onError = (dynamic error) {
    socket.off('connect', onConnect);
    socket.off('connect_error', onError);
    if (!completer.isCompleted) {
      completer.completeError(error is Object ? error : StateError('connect_error'));
    }
  };
  socket.on('connect', onConnect);
  socket.on('connect_error', onError);
  return completer.future;
}

/// Sessão de painel: Socket.IO + mediasoup recv transport + consumo de áudio.
class PanelSession extends ChangeNotifier {
  PanelSession({
    required this.signalUrl,
    required this.roomId,
  });

  final String signalUrl;
  final String roomId;

  String statusLabel = 'iniciando';
  final List<String> logLines = <String>[];
  RTCVideoRenderer? remoteRenderer;

  io.Socket? _socket;
  Device? _device;
  Transport? _recvTransport;
  final Set<String> _consumedProducerIds = <String>{};
  Consumer? _activeConsumer;
  bool _resyncInProgress = false;

  void _log(String line) {
    final String stamp = DateTime.now().toIso8601String().substring(11, 23);
    logLines.add('[$stamp] $line');
    if (logLines.length > 120) {
      logLines.removeAt(0);
    }
    notifyListeners();
  }

  void _setStatus(String value) {
    statusLabel = value;
    notifyListeners();
  }

  Future<void> start() async {
    _setStatus('conectando');
    await _disposeMedia();
    _socket?.disconnect();
    _socket?.dispose();
    _socket = null;

    final io.Socket socket = io.io(
      signalUrl,
      io.OptionBuilder()
          .setTransports(<String>['websocket', 'polling'])
          .enableReconnection()
          .setReconnectionAttempts(100)
          .setReconnectionDelay(1000)
          .setReconnectionDelayMax(8000)
          .build(),
    );
    _socket = socket;

    socket.onConnect((_) {
      _log('Socket conectado (id=${socket.id})');
    });
    socket.onDisconnect((String reason) {
      _log('Socket desconectado: $reason');
      _setStatus('desconectado');
    });

    socket.onReconnect((_) {
      unawaited(_resyncAfterSocketReconnect(socket));
    });

    socket.on('new-producer', (dynamic data) {
      if (data is! Map) {
        return;
      }
      final Map<String, dynamic> map = Map<String, dynamic>.from(data);
      unawaited(_consumeProducer(map));
    });

    socket.on('producer-closed', (dynamic data) {
      if (data is! Map) {
        return;
      }
      final Map<String, dynamic> map = Map<String, dynamic>.from(data);
      final String? producerId = map['producerId'] as String?;
      if (producerId == null) {
        return;
      }
      _log('producer-closed: $producerId');
      if (_activeConsumer?.producerId == producerId) {
        unawaited(_closeActiveConsumer());
      }
      _consumedProducerIds.remove(producerId);
      _setStatus('aguardando operador');
    });

    socket.connect();

    try {
      await _waitForSocketConnected(socket);
      await _establishPanelMedia(socket);
    } catch (error, stack) {
      _log('Falha: $error');
      _setStatus('erro');
      if (kDebugMode) {
        debugPrintStack(stackTrace: stack);
      }
      await _disposeMedia();
      socket.disconnect();
    }
  }

  Future<void> _resyncAfterSocketReconnect(io.Socket socket) async {
    if (_resyncInProgress || !socket.connected) {
      return;
    }
    _resyncInProgress = true;
    _log('Socket reconectado — refazendo handshake mediasoup');
    try {
      await _disposeMedia();
      await _establishPanelMedia(socket);
    } catch (error, stack) {
      _log('Resync falhou: $error');
      _setStatus('erro');
      if (kDebugMode) {
        debugPrintStack(stackTrace: stack);
      }
    } finally {
      _resyncInProgress = false;
    }
  }

  Future<void> _establishPanelMedia(io.Socket socket) async {
    _log('join-room role=panel room=$roomId');
    final Map<String, dynamic> join = await emitExpectOk(socket, 'join-room', <String, dynamic>{
      'roomId': roomId,
      'role': 'panel',
    });

    _log('get-rtp-capabilities');
    final Map<String, dynamic> caps = await emitExpectOk(
      socket,
      'get-rtp-capabilities',
      <String, dynamic>{'roomId': roomId},
    );

    final Device device = Device();
    final dynamic rawCaps = caps['rtpCapabilities'];
    if (rawCaps is! Map) {
      throw StateError('rtpCapabilities inválidas');
    }
    final RtpCapabilities routerCaps =
        RtpCapabilities.fromMap(Map<String, dynamic>.from(rawCaps));
    await device.load(routerRtpCapabilities: routerCaps);
    _device = device;
    _log('Device.load OK');

    _log('create-transport (recv)');
    final Map<String, dynamic> transportJson = await emitExpectOk(
      socket,
      'create-transport',
      <String, dynamic>{
        'roomId': roomId,
        'direction': 'recv',
      },
    );

    final dynamic transportNode = transportJson['transport'];
    if (transportNode is! Map) {
      throw StateError('transport inválido');
    }
    final Map<String, dynamic> transportMap =
        Map<String, dynamic>.from(transportNode);

    final RTCVideoRenderer renderer = RTCVideoRenderer();
    await renderer.initialize();
    remoteRenderer = renderer;
    notifyListeners();

    final Transport recvTransport = device.createRecvTransportFromMap(
      transportMap,
      consumerCallback: (dynamic consumer, dynamic accept) {
        final Consumer mediaConsumer = consumer as Consumer;
        _activeConsumer = mediaConsumer;
        renderer.srcObject = mediaConsumer.stream;
        _setStatus('reproduzindo');
        _log('Consumer ativo: ${mediaConsumer.id}');
        final void Function() done = accept as void Function();
        done();
        notifyListeners();
      },
    );
    _recvTransport = recvTransport;

    recvTransport.on('connect', (dynamic raw) {
      if (raw is! Map) {
        return;
      }
      final Map<String, dynamic> data = Map<String, dynamic>.from(raw);
      final dynamic dtls = data['dtlsParameters'];
      final void Function() callback = data['callback'] as void Function();
      final Function errback = data['errback'] as Function;
      Future<void> run() async {
        try {
          _log('transport → connect (DTLS)');
          await emitExpectOk(
            socket,
            'connect-transport',
            <String, dynamic>{
              'roomId': roomId,
              'transportId': recvTransport.id,
              'dtlsParameters': dtls,
            },
          );
          callback();
        } catch (error, stack) {
          _log('connect-transport erro: $error');
          if (kDebugMode) {
            debugPrintStack(stackTrace: stack);
          }
          errback(error);
        }
      }

      unawaited(run());
    });

    final List<dynamic> producersRaw =
        (join['producers'] as List<dynamic>?) ?? <dynamic>[];
    for (final dynamic item in producersRaw) {
      if (item is Map) {
        await _consumeProducer(Map<String, dynamic>.from(item));
      }
    }
    if (producersRaw.isEmpty) {
      _setStatus('aguardando operador');
      _log('Nenhum produtor ainda — aguardando new-producer');
    }
  }

  Future<void> _closeActiveConsumer() async {
    final Consumer? consumer = _activeConsumer;
    _activeConsumer = null;
    if (consumer != null) {
      await consumer.close();
    }
    remoteRenderer?.srcObject = null;
    notifyListeners();
  }

  Future<void> _consumeProducer(Map<String, dynamic> summary) async {
    final io.Socket? socket = _socket;
    final Device? device = _device;
    final Transport? recvTransport = _recvTransport;
    if (socket == null || device == null || recvTransport == null) {
      return;
    }
    final String? producerId = summary['producerId'] as String?;
    final String? peerId = summary['peerId'] as String?;
    if (producerId == null || peerId == null) {
      return;
    }
    if (_consumedProducerIds.contains(producerId)) {
      return;
    }
    try {
      _log('consume → producer=$producerId');
      final Map<String, dynamic> response = await emitExpectOk(
        socket,
        'consume',
        <String, dynamic>{
          'roomId': roomId,
          'transportId': recvTransport.id,
          'producerId': producerId,
          'rtpCapabilities': device.rtpCapabilities.toMap(),
        },
      );
      final dynamic rtpRaw = response['rtpParameters'];
      if (rtpRaw is! Map) {
        throw StateError('rtpParameters inválidas');
      }
      recvTransport.consume(
        id: response['id'] as String,
        producerId: producerId,
        peerId: peerId,
        kind: RTCRtpMediaType.RTCRtpMediaTypeAudio,
        rtpParameters:
            RtpParameters.fromMap(Map<String, dynamic>.from(rtpRaw)),
      );
      _consumedProducerIds.add(producerId);
    } catch (error) {
      _log('consume falhou: $error');
    }
  }

  Future<void> _disposeMedia() async {
    await _closeActiveConsumer();
    final Transport? transport = _recvTransport;
    _recvTransport = null;
    if (transport != null) {
      await transport.close();
    }
    _device = null;
    _consumedProducerIds.clear();
    final RTCVideoRenderer? renderer = remoteRenderer;
    remoteRenderer = null;
    if (renderer != null) {
      await renderer.dispose();
    }
    notifyListeners();
  }

  @override
  void dispose() {
    final io.Socket? socket = _socket;
    _socket = null;
    socket?.disconnect();
    socket?.dispose();
    unawaited(_disposeMedia());
    super.dispose();
  }
}
