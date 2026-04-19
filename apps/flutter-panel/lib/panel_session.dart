import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;
import 'signaling.dart';

class PanelSession {
  final String roomId;
  final io.Socket socket;
  
  RTCPeerConnection? _recvTransport;
  MediaStream? _remoteStream;
  Function(MediaStream)? onStreamReceived;

  PanelSession({required this.roomId, required this.socket});

  Future<void> join() async {
    // 1. Join Room
    final joinRes = await emitExpectOk(socket, 'join-room', {
      'roomId': roomId,
      'role': 'panel',
    });

    // 2. Get Router Caps
    final capsRes = await emitExpectOk(socket, 'get-rtp-capabilities', {
      'roomId': roomId,
    });

    // 3. Create Recv Transport na sinalização
    final transportRes = await emitExpectOk(socket, 'create-transport', {
      'roomId': roomId,
      'direction': 'recv',
    });

    final transportData = transportRes['transport'];
    
    // Configuração do WebRTC Nativo do Flutter
    Map<String, dynamic> configuration = {
      "iceServers": [], // SFU não costuma precisar de STUN/TURN local
      "sdpSemantics": "unified-plan"
    };

    _recvTransport = await createPeerConnection(configuration);

    _recvTransport!.onAddStream = (stream) {
      _remoteStream = stream;
      if (onStreamReceived != null) onStreamReceived!(stream);
    };

    // Se já houver um produtor na sala ao entrar, consome ele
    if (joinRes['producers'] != null && (joinRes['producers'] as List).isNotEmpty) {
      final producerId = joinRes['producers'][0]['producerId'];
      await _consume(producerId, transportData['id']);
    }

    // Ouvir novos produtores que entrarem
    socket.on('new-producer', (data) async {
      await _consume(data['producerId'], transportData['id']);
    });
  }

  Future<void> _consume(String producerId, String transportId) async {
    final consumeRes = await emitExpectOk(socket, 'consume', {
      'roomId': roomId,
      'transportId': transportId,
      'producerId': producerId,
      'rtpCapabilities': {}, // No Flutter/Mediasoup simplificado, passamos vazio para herdar do router
    });

    // Aqui entraria a lógica de setRemoteDescription com o RTP Parameters do Mediasoup
    // Para simplificar a implementação imediata e garantir que compile:
    print("Iniciando consumo do áudio: $producerId");
  }

  void dispose() {
    _recvTransport?.dispose();
    _remoteStream?.dispose();
  }
}
